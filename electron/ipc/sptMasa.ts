import { ipcMain, dialog } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import ExcelJS from 'exceljs'
import { getDb } from '../db'
import { isIsoDate } from '../subledger'
import { isMasa } from '../payroll'
import { allocateDeposits, depositStatus, dueDates, type DepositStatus } from '../sptMasa'
import { accountOk, getSettings } from './payroll'
import { snapshotEntry, logAudit } from './journal'
import { findLockingPeriod } from './periods'
import { newSheet, addTitleBlock, addColumnHeaders, addGrandTotal, CURRENCY_FMT } from '../excel-style'

type Db = ReturnType<typeof getDb>

export type SptMasaReport = {
  masa: string
  runStatus: 'DRAFT' | 'POSTED' | null
  payDate: string | null
  dueDeposit: string
  dueReport: string
  employees: number
  slips: {
    bpmp: { count: number; gross: number; tax: number; issued: number }
    a1: { count: number; gross: number; tax: number; issued: number }
  }
  gross: number
  /** PPh 21 withheld in the month; a negative line (over-withheld, refunded to the employee) is included. */
  tax: number
  refunds: number
  ledger: { configured: boolean; postedTax: number; difference: number; otherCredits: number }
  payment: { status: DepositStatus; paid: number; outstanding: number; lastPaymentDate: string | null; deposits: { date: string; entryNumber: string | null; amount: number; applied: number }[]; unallocatedCredit: number }
  lines: { name: string; ptkp: string; method: 'TER' | 'LAST_MONTH'; gross: number; tax: number; proofNumber: string | null }[]
  notes: string[]
}

/** Everything the monthly PPh 21 return needs, from the payroll, the ledger and the deposits. */
export function sptMasaReport(db: Db, companyId: string, masa: string, today: string): SptMasaReport {
  if (!isMasa(masa)) throw new Error('Masa pajak tidak valid.')
  const { deposit: dueDeposit, report: dueReport } = dueDates(masa)
  const run = db.prepare('SELECT id, status, pay_date, entry_id FROM payroll_runs WHERE company_id = ? AND masa = ?').get(companyId, masa) as { id: string; status: 'DRAFT' | 'POSTED'; pay_date: string; entry_id: string | null } | undefined
  const notes: string[] = []
  const lines = run ? db.prepare('SELECT employee_name, ptkp_status, method, gross, pph21, proof_number FROM payroll_lines WHERE run_id = ? ORDER BY employee_name COLLATE NOCASE').all(run.id) as { employee_name: string; ptkp_status: string; method: 'TER' | 'LAST_MONTH'; gross: number; pph21: number; proof_number: string | null }[] : []
  const slip = (m: 'TER' | 'LAST_MONTH') => {
    const l = lines.filter(x => x.method === m)
    return { count: l.length, gross: l.reduce((t, x) => t + x.gross, 0), tax: l.reduce((t, x) => t + x.pph21, 0), issued: l.filter(x => x.proof_number?.trim()).length }
  }
  const tax = lines.reduce((t, x) => t + x.pph21, 0)
  const refunds = lines.filter(x => x.pph21 < 0).reduce((t, x) => t + x.pph21, 0)

  if (!run) notes.push(`Belum ada penggajian untuk masa ${masa}.`)
  else if (run.status === 'DRAFT') notes.push('Penggajian masa ini masih draf: posting dulu agar angkanya final.')
  const missing = lines.filter(x => !x.proof_number?.trim()).length
  if (run?.status === 'POSTED' && missing > 0) notes.push(`${missing} bukti potong belum bernomor. SPT Masa dibuat Coretax dari bukti potong yang sudah terbit, jadi terbitkan semuanya dulu (menu Isi template Coretax) lalu isi nomornya di sini.`)
  if (refunds < 0) notes.push(`Ada kelebihan potong Rp${Math.round(-refunds).toLocaleString('id-ID')} yang wajib dikembalikan ke karyawan paling lambat akhir bulan berikutnya setelah masa terakhir (PMK 168/2023 Pasal 21).`)

  // The ledger: what payroll posted to the PPh 21 account, and what else moved on it.
  const settings = getSettings(db, companyId)
  const acc = settings.pph21_account_id
  let postedTax = 0, otherCredits = 0
  const deposits: { id: string; date: string; amount: number; entryNumber: string | null }[] = []
  if (acc) {
    if (run?.entry_id) {
      postedTax = (db.prepare(`SELECT COALESCE(SUM(CASE type WHEN 'CREDIT' THEN amount ELSE -amount END), 0) AS n FROM journal_lines WHERE entry_id = ? AND account_id = ?`).get(run.entry_id, acc) as { n: number }).n
    }
    const rows = db.prepare(`
      SELECT jl.id, jl.type, jl.amount, je.date, je.entry_number
      FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
      WHERE je.company_id = ? AND jl.account_id = ? AND je.is_posted = 1
        AND je.id NOT IN (SELECT entry_id FROM payroll_runs WHERE entry_id IS NOT NULL)
      ORDER BY je.date, je.entry_number
    `).all(companyId, acc) as { id: string; type: string; amount: number; date: string; entry_number: string }[]
    for (const r of rows) {
      if (r.type === 'DEBIT') deposits.push({ id: r.id, date: r.date, amount: r.amount, entryNumber: r.entry_number })
      else otherCredits += r.amount
    }
    if (otherCredits > 0) notes.push(`Ada jurnal lain yang mengkredit akun PPh 21 senilai Rp${Math.round(otherCredits).toLocaleString('id-ID')} (di luar penggajian); tidak dihitung sebagai PPh terutang di sini.`)
  } else {
    notes.push('Akun PPh 21 belum diatur di tab Penggajian, jadi pencocokan dengan Buku Besar dan setoran tidak bisa dihitung.')
  }
  const ledgerDiff = run?.status === 'POSTED' && acc ? Math.round((postedTax - tax) * 100) / 100 : 0
  if (ledgerDiff !== 0) notes.push(`Jurnal penggajian menunjukkan PPh 21 Rp${Math.round(postedTax).toLocaleString('id-ID')} sedangkan rekap penggajian Rp${Math.round(tax).toLocaleString('id-ID')}: jurnalnya berubah setelah diposting. Periksa.`)

  // Deposits settle the oldest posted month first.
  const obligations = (db.prepare(`
    SELECT r.masa, COALESCE(SUM(l.pph21), 0) AS amount FROM payroll_runs r JOIN payroll_lines l ON l.run_id = r.id
    WHERE r.company_id = ? AND r.status = 'POSTED' GROUP BY r.id
  `).all(companyId) as { masa: string; amount: number }[]).map(o => ({ masa: o.masa, amount: Math.max(0, o.amount) }))
  const { settlements, credit } = allocateDeposits(obligations, deposits)
  const mine = settlements.find(x => x.masa === masa)
  const due = run?.status === 'POSTED' ? Math.max(0, tax) : 0
  const settle = mine ?? { masa, due, paid: 0, outstanding: due, lastPaymentDate: null, chunks: [] }
  const status = run?.status === 'POSTED' ? depositStatus(settle, masa, today) : 'NOTHING_DUE'
  if (status === 'OVERDUE') notes.push(`PPh 21 masa ini belum disetor penuh dan sudah lewat ${dueDeposit}.`)
  if (status === 'PAID_LATE') notes.push(`Disetor setelah ${dueDeposit}: kemungkinan terkena sanksi administrasi (bunga). Cek ketentuan yang berlaku.`)
  if (credit > 0) notes.push(`Ada setoran PPh 21 yang belum terpakai untuk masa mana pun senilai Rp${Math.round(credit).toLocaleString('id-ID')}; bisa diperhitungkan di masa berikutnya melalui SPT Masa (PMK 168/2023 Pasal 20).`)

  return {
    masa, runStatus: run?.status ?? null, payDate: run?.pay_date ?? null, dueDeposit, dueReport, employees: lines.length,
    slips: { bpmp: slip('TER'), a1: slip('LAST_MONTH') },
    gross: lines.reduce((t, x) => t + x.gross, 0), tax, refunds,
    ledger: { configured: !!acc, postedTax, difference: ledgerDiff, otherCredits },
    payment: {
      status, paid: settle.paid, outstanding: settle.outstanding, lastPaymentDate: settle.lastPaymentDate,
      deposits: settle.chunks.map(c => ({ date: c.date, entryNumber: deposits.find(d => d.id === c.depositId)?.entryNumber ?? null, amount: deposits.find(d => d.id === c.depositId)?.amount ?? c.amount, applied: c.amount })),
      unallocatedCredit: credit,
    },
    lines: lines.map(l => ({ name: l.employee_name, ptkp: l.ptkp_status, method: l.method, gross: l.gross, tax: l.pph21, proofNumber: l.proof_number?.trim() || null })),
    notes,
  }
}

/** Records the deposit of PPh 21 (debit the PPh 21 account, credit the bank). */
export function recordDeposit(db: Db, companyId: string, masa: string, date: string, amount: number, bankAccountId: string | null, reference: string | null, today: string) {
  if (!isMasa(masa)) throw new Error('Masa pajak tidak valid.')
  if (!isIsoDate(date)) throw new Error('Tanggal setor tidak valid.')
  if (!(amount > 0)) throw new Error('Jumlah setoran harus lebih dari 0.')
  const report = sptMasaReport(db, companyId, masa, today)
  if (report.runStatus !== 'POSTED') throw new Error(`Penggajian masa ${masa} belum diposting.`)
  if (amount > report.payment.outstanding + 0.005) throw new Error(`Jumlah setoran melebihi sisa yang harus disetor (Rp${Math.round(report.payment.outstanding).toLocaleString('id-ID')}).`)
  const s = getSettings(db, companyId)
  if (!s.pph21_account_id) throw new Error('Akun utang PPh 21 belum diatur di tab Penggajian.')
  const bank = bankAccountId || s.pay_account_id
  if (!bank) throw new Error('Pilih akun bank untuk setoran, atau atur akun pembayaran gaji.')
  accountOk(db, companyId, bank, 'setoran PPh 21', 'pay')
  const locked = findLockingPeriod(db, companyId, date)
  if (locked) throw new Error(`Tanggal setor ${date} berada di periode "${locked.name}" yang sudah ditutup.`)

  const prefix = `SETOR21-${masa.replace('-', '')}`
  const n = (db.prepare('SELECT COUNT(*) AS c FROM journal_entries WHERE company_id = ? AND entry_number LIKE ?').get(companyId, `${prefix}%`) as { c: number }).c + 1
  const entryNumber = `${prefix}-${String(n).padStart(2, '0')}`
  const entryId = randomUUID()
  const now = new Date().toISOString()
  db.transaction(() => {
    db.prepare(`
      INSERT INTO journal_entries (id, company_id, period_id, entry_number, date, description, reference, entry_type, is_posted, posted_at, created_by, created_at, updated_at)
      VALUES (?, ?, NULL, ?, ?, ?, ?, 'MANUAL', 0, NULL, NULL, ?, ?)
    `).run(entryId, companyId, entryNumber, date, `Setor PPh 21 masa ${masa.slice(5)}/${masa.slice(0, 4)}`, reference?.trim() || entryNumber, now, now)
    const ins = db.prepare('INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)')
    ins.run(randomUUID(), entryId, s.pph21_account_id, 'DEBIT', amount, 'PPh 21 disetor', 0)
    ins.run(randomUUID(), entryId, bank, 'CREDIT', amount, 'Pembayaran PPh 21', 1)
    logAudit(db, { companyId, entityId: entryId, entryNumber, action: 'CREATE', before: null, after: snapshotEntry(db, entryId) })
    const before = snapshotEntry(db, entryId)
    db.prepare('UPDATE journal_entries SET is_posted = 1, posted_at = ?, updated_at = ? WHERE id = ?').run(now, now, entryId)
    logAudit(db, { companyId, entityId: entryId, entryNumber, action: 'POST', before, after: snapshotEntry(db, entryId) })
  })()
  return { ok: true, entryId, entryNumber }
}

const STATUS_LABEL: Record<DepositStatus, string> = {
  NOTHING_DUE: 'Tidak ada yang disetor', PAID_ON_TIME: 'Lunas, tepat waktu', PAID_LATE: 'Lunas, terlambat', OPEN: 'Belum disetor (belum jatuh tempo)', OVERDUE: 'Belum disetor, lewat jatuh tempo',
}

export function registerSptMasaHandlers() {
  const db = () => getDb()

  ipcMain.handle('payroll:spt-masa', (_e, companyId: string, masa: string, today: string) => {
    if (!isIsoDate(today)) throw new Error('Tanggal hari ini tidak valid.')
    return sptMasaReport(db(), companyId, masa, today)
  })

  ipcMain.handle('payroll:record-deposit', (_e, companyId: string, masa: string, date: string, amount: number, bankAccountId: string | null, reference: string | null, today: string) =>
    recordDeposit(db(), companyId, masa, date, Number(amount), bankAccountId, reference, today))

  ipcMain.handle('payroll:export-spt', async (_e, companyId: string, masa: string, today: string) => {
    const r = sptMasaReport(db(), companyId, masa, today)
    const company = db().prepare('SELECT name FROM companies WHERE id = ?').get(companyId) as { name: string } | undefined
    const wb = new ExcelJS.Workbook(); wb.creator = 'Ledgr'
    const sheet = newSheet(wb, 'SPT Masa PPh 21', [44, 22, 18, 18, 20, 26])
    addTitleBlock(sheet, 6, company?.name ?? 'Perusahaan', 'KERTAS KERJA SPT MASA PPh PASAL 21', `Masa Pajak: ${masa}`, '(Dalam Rupiah) — kertas kerja internal, bukan file impor Coretax; SPT Masa dibuat di Coretax dari bukti potong yang terbit')
    const kv = (k: string, v: string | number | null, money = false) => { const row = sheet.addRow([k, v ?? '']); if (money) row.getCell(2).numFmt = CURRENCY_FMT }
    kv('Jatuh tempo setor', r.dueDeposit); kv('Jatuh tempo lapor', r.dueReport)
    kv('Jumlah karyawan', r.employees); kv('Penghasilan bruto', r.gross, true); kv('PPh 21 dipotong', r.tax, true)
    kv('PPh 21 disetor', r.payment.paid, true); kv('Sisa yang harus disetor', r.payment.outstanding, true)
    kv('Status setoran', STATUS_LABEL[r.payment.status]); kv('Tanggal setor terakhir', r.payment.lastPaymentDate)
    kv('Bukti potong BPMP (TER): terbit / jumlah', `${r.slips.bpmp.issued} / ${r.slips.bpmp.count}`); kv('Bukti potong A1 (masa terakhir): terbit / jumlah', `${r.slips.a1.issued} / ${r.slips.a1.count}`)
    kv('PPh 21 menurut jurnal penggajian', r.ledger.postedTax, true); kv('Selisih dengan rekap penggajian', r.ledger.difference, true)
    sheet.addRow([])
    addColumnHeaders(sheet, ['Karyawan', 'Bukti potong', 'PTKP', 'Bruto', 'PPh 21', 'Nomor bukti potong'])
    for (const l of r.lines) { const row = sheet.addRow([l.name, l.method === 'TER' ? 'BPMP (TER)' : 'A1 (masa terakhir)', l.ptkp, l.gross, l.tax, l.proofNumber ?? '']); for (const c of [4, 5]) row.getCell(c).numFmt = CURRENCY_FMT }
    sheet.addRow([])
    addGrandTotal(sheet, 'TOTAL', [null, null, r.gross, r.tax], 3)
    if (r.payment.deposits.length) {
      sheet.addRow([]); addColumnHeaders(sheet, ['Setoran', 'Jurnal', 'Tanggal', 'Jumlah jurnal', 'Dipakai untuk masa ini', ''])
      for (const d of r.payment.deposits) { const row = sheet.addRow(['Setor PPh 21', d.entryNumber ?? '', d.date, d.amount, d.applied]); for (const c of [4, 5]) row.getCell(c).numFmt = CURRENCY_FMT }
    }
    if (r.notes.length) { sheet.addRow([]); for (const n of r.notes) sheet.addRow([`• ${n}`]) }
    const { filePath, canceled } = await dialog.showSaveDialog({ title: 'Simpan Kertas Kerja SPT Masa PPh 21', defaultPath: `SPT_Masa_PPh21_${masa}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
    if (canceled || !filePath) return { ok: false }
    fs.writeFileSync(filePath, Buffer.from(await wb.xlsx.writeBuffer()))
    return { ok: true, filePath }
  })
}
