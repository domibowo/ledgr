import { ipcMain, dialog } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import ExcelJS from 'exceljs'
import { getDb } from '../db'
import { isIsoDate } from '../subledger'
import { PPH_PAYABLE, isValidMasa, masaRange, hasValidNpwp } from '../withholding'
import { allocateDeposits, depositStatus, dueDates, splitProportionally, type DepositStatus } from '../sptMasa'
import { accountOk } from './payroll'
import { snapshotEntry, logAudit } from './journal'
import { findLockingPeriod } from './periods'
import { newSheet, addTitleBlock, addColumnHeaders, addGrandTotal, CURRENCY_FMT } from '../excel-style'

type Db = ReturnType<typeof getDb>

export type UnifikasiReport = {
  masa: string
  dueDeposit: string
  dueReport: string
  groups: { article: string; typeName: string; code: string | null; count: number; base: number; tax: number; issued: number }[]
  count: number
  base: number
  tax: number
  issued: number
  drafts: number
  ledger: { accountsTagged: number; postedCredits: number; difference: number }
  payment: { status: DepositStatus; paid: number; outstanding: number; lastPaymentDate: string | null; deposits: { date: string; entryNumber: string | null; amount: number; applied: number }[]; unallocatedCredit: number }
  records: { id: string; date: string; party: string | null; npwpOk: boolean; type: string; article: string; code: string | null; base: number; rate: number; tax: number; proofNumber: string | null }[]
  notes: string[]
}

const round2 = (n: number) => Math.round(n * 100) / 100
const rp = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`

type RecordRow = { id: string; date: string; masa: string; party_name: string | null; party_npwp: string | null; type_name: string; article: string; code: string | null; base: number; rate: number; tax: number; proof_number: string | null; account_id: string | null }

function postedRecords(db: Db, companyId: string, where: string, ...params: unknown[]): RecordRow[] {
  return db.prepare(`
    SELECT w.id, w.date, w.masa, w.party_name, w.party_npwp, w.type_name, w.article, COALESCE(w.tax_object_code, t.tax_object_code) AS code,
           w.base, w.rate, w.tax, w.proof_number, jl.account_id
    FROM withholdings w
    JOIN journal_entries je ON je.id = w.entry_id AND je.is_posted = 1
    LEFT JOIN withholding_types t ON t.id = w.type_id
    LEFT JOIN journal_lines jl ON jl.id = w.line_id
    WHERE w.company_id = ? AND w.direction = 'WITHHELD' ${where} ORDER BY w.date, w.id
  `).all(companyId, ...params) as RecordRow[]
}

/** What the monthly PPh Unifikasi return (PPh 23 and 4(2) withheld from vendors) needs, from the records, the ledger and the deposits. */
export function unifikasiReport(db: Db, companyId: string, masa: string, today: string): UnifikasiReport {
  if (!isValidMasa(masa)) throw new Error('Masa pajak tidak valid.')
  const { deposit: dueDeposit, report: dueReport } = dueDates(masa)
  const records = postedRecords(db, companyId, 'AND w.masa = ?', masa)
  const drafts = (db.prepare(`
    SELECT COUNT(*) AS c FROM withholdings w JOIN journal_entries je ON je.id = w.entry_id
    WHERE w.company_id = ? AND w.direction = 'WITHHELD' AND w.masa = ? AND je.is_posted = 0
  `).get(companyId, masa) as { c: number }).c
  const notes: string[] = []

  const groups = new Map<string, UnifikasiReport['groups'][number]>()
  for (const r of records) {
    const key = `${r.article}|${r.type_name}`
    const g = groups.get(key) ?? { article: r.article, typeName: r.type_name, code: r.code, count: 0, base: 0, tax: 0, issued: 0 }
    g.count++; g.base += r.base; g.tax += r.tax
    if (r.proof_number?.trim()) g.issued++
    groups.set(key, g)
  }
  const tax = round2(records.reduce((t, r) => t + r.tax, 0))
  const issued = records.filter(r => r.proof_number?.trim()).length

  // Ledger tie-out: what was credited to the PPh payable accounts in the month by posted journals.
  const { from, to } = masaRange(masa)
  const tagged = (db.prepare('SELECT COUNT(*) AS c FROM accounts WHERE company_id = ? AND sub_type = ?').get(companyId, PPH_PAYABLE) as { c: number }).c
  const credits = round2((db.prepare(`
    SELECT COALESCE(SUM(jl.amount), 0) AS v FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id
    WHERE je.company_id = ? AND je.is_posted = 1 AND a.sub_type = ? AND jl.type = 'CREDIT' AND je.date BETWEEN ? AND ?
  `).get(companyId, PPH_PAYABLE, from, to) as { v: number }).v)
  const difference = tagged > 0 ? round2(tax - credits) : 0

  // Deposits are the debits on the PPh payable accounts; they settle the oldest month first.
  const deposits = (db.prepare(`
    SELECT jl.id, jl.amount, je.date, je.entry_number FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id
    WHERE je.company_id = ? AND je.is_posted = 1 AND a.sub_type = ? AND jl.type = 'DEBIT' ORDER BY je.date, je.entry_number
  `).all(companyId, PPH_PAYABLE) as { id: string; amount: number; date: string; entry_number: string }[]).map(d => ({ id: d.id, date: d.date, amount: d.amount, entryNumber: d.entry_number }))
  const obligations = (db.prepare(`
    SELECT w.masa, SUM(w.tax) AS amount FROM withholdings w JOIN journal_entries je ON je.id = w.entry_id
    WHERE w.company_id = ? AND w.direction = 'WITHHELD' AND je.is_posted = 1 GROUP BY w.masa
  `).all(companyId) as { masa: string; amount: number }[]).map(o => ({ masa: o.masa, amount: round2(o.amount) }))
  const { settlements, credit } = allocateDeposits(obligations, deposits)
  const mine = settlements.find(s => s.masa === masa) ?? { masa, due: 0, paid: 0, outstanding: 0, lastPaymentDate: null, chunks: [] }
  const status = depositStatus(mine, masa, today)

  if (tagged === 0) notes.push('Belum ada akun yang ditandai "Utang PPh (dipotong)" di Bagan Akun, jadi pencocokan dengan Buku Besar dan setoran tidak bisa dihitung.')
  if (drafts > 0) notes.push(`${drafts} pemotongan dari jurnal draf tidak dihitung (posting jurnalnya dulu).`)
  const missing = records.length - issued
  if (missing > 0) notes.push(`${missing} bukti potong belum bernomor. SPT Masa dibuat Coretax dari bukti potong yang sudah terbit: terbitkan semuanya (tab PPh dipotong > Isi template Coretax) lalu isi nomornya.`)
  const noCode = records.filter(r => !r.code).length
  if (noCode > 0) notes.push(`${noCode} pemotongan belum punya kode objek pajak, sehingga tidak bisa dibuatkan bukti potong lewat template.`)
  const noNpwp = records.filter(r => !hasValidNpwp(r.party_npwp)).length
  if (noNpwp > 0) notes.push(`${noNpwp} pemotongan pada pihak tanpa NPWP/NIK valid; Coretax mewajibkannya untuk bukti potong.`)
  if (difference !== 0) notes.push(`Rekap pemotongan ${rp(tax)} berbeda ${rp(Math.abs(difference))} dari yang dijurnal ke akun utang PPh bulan ini (${rp(credits)}). ${difference < 0 ? 'Ada baris pada akun PPh yang belum diberi rincian pemotongan.' : 'Ada rincian pemotongan yang tidak sesuai dengan jurnalnya.'}`)
  if (status === 'OVERDUE') notes.push(`PPh masa ini belum disetor penuh dan sudah lewat ${dueDeposit}.`)
  if (status === 'PAID_LATE') notes.push(`Disetor setelah ${dueDeposit}: kemungkinan terkena sanksi administrasi (bunga). Cek ketentuan yang berlaku.`)
  if (credit > 0) notes.push(`Ada setoran yang belum terpakai untuk masa mana pun senilai ${rp(credit)}; bisa diperhitungkan di masa berikutnya.`)

  return {
    masa, dueDeposit, dueReport,
    groups: [...groups.values()].map(g => ({ ...g, base: round2(g.base), tax: round2(g.tax) })),
    count: records.length, base: round2(records.reduce((t, r) => t + r.base, 0)), tax, issued, drafts,
    ledger: { accountsTagged: tagged, postedCredits: credits, difference },
    payment: {
      status, paid: mine.paid, outstanding: mine.outstanding, lastPaymentDate: mine.lastPaymentDate,
      deposits: mine.chunks.map(c => ({ date: c.date, entryNumber: deposits.find(d => d.id === c.depositId)?.entryNumber ?? null, amount: deposits.find(d => d.id === c.depositId)?.amount ?? c.amount, applied: c.amount })),
      unallocatedCredit: credit,
    },
    records: records.map(r => ({ id: r.id, date: r.date, party: r.party_name, npwpOk: hasValidNpwp(r.party_npwp), type: r.type_name, article: r.article, code: r.code, base: r.base, rate: r.rate, tax: r.tax, proofNumber: r.proof_number?.trim() || null })),
    notes,
  }
}

/** Records the deposit of PPh Unifikasi: the debit is split over the payable accounts in proportion to what each carries for the month. */
export function recordUnifikasiDeposit(db: Db, companyId: string, masa: string, date: string, amount: number, bankAccountId: string, reference: string | null, today: string) {
  if (!isValidMasa(masa)) throw new Error('Masa pajak tidak valid.')
  if (!isIsoDate(date)) throw new Error('Tanggal setor tidak valid.')
  if (!(amount > 0)) throw new Error('Jumlah setoran harus lebih dari 0.')
  if (!bankAccountId) throw new Error('Pilih akun bank untuk setoran.')
  const report = unifikasiReport(db, companyId, masa, today)
  if (report.payment.outstanding <= 0.005) throw new Error(`Tidak ada PPh masa ${masa} yang perlu disetor.`)
  if (amount > report.payment.outstanding + 0.005) throw new Error(`Jumlah setoran melebihi sisa yang harus disetor (${rp(report.payment.outstanding)}).`)
  accountOk(db, companyId, bankAccountId, 'setoran PPh', 'pay')
  const locked = findLockingPeriod(db, companyId, date)
  if (locked) throw new Error(`Tanggal setor ${date} berada di periode "${locked.name}" yang sudah ditutup.`)

  // Share per payable account, from the month's records.
  const rows = postedRecords(db, companyId, 'AND w.masa = ?', masa)
  const fallback = (db.prepare('SELECT id FROM accounts WHERE company_id = ? AND sub_type = ? AND is_active = 1 ORDER BY code LIMIT 1').get(companyId, PPH_PAYABLE) as { id: string } | undefined)?.id
  const perAccount = new Map<string, number>()
  for (const r of rows) { const a = r.account_id ?? fallback; if (a) perAccount.set(a, (perAccount.get(a) ?? 0) + r.tax) }
  if ([...perAccount.values()].reduce((a, b) => a + b, 0) <= 0) throw new Error('Akun utang PPh untuk masa ini tidak ditemukan.')
  const shares = splitProportionally(amount, [...perAccount.entries()].map(([key, weight]) => ({ key, weight })))
    .map(s => ({ account: s.key, amount: s.amount }))

  const prefix = `SETOR-UNI-${masa.replace('-', '')}`
  const n = (db.prepare('SELECT COUNT(*) AS c FROM journal_entries WHERE company_id = ? AND entry_number LIKE ?').get(companyId, `${prefix}%`) as { c: number }).c + 1
  const entryNumber = `${prefix}-${String(n).padStart(2, '0')}`
  const entryId = randomUUID()
  const now = new Date().toISOString()
  db.transaction(() => {
    db.prepare(`
      INSERT INTO journal_entries (id, company_id, period_id, entry_number, date, description, reference, entry_type, is_posted, posted_at, created_by, created_at, updated_at)
      VALUES (?, ?, NULL, ?, ?, ?, ?, 'MANUAL', 0, NULL, NULL, ?, ?)
    `).run(entryId, companyId, entryNumber, date, `Setor PPh Unifikasi masa ${masa.slice(5)}/${masa.slice(0, 4)}`, reference?.trim() || entryNumber, now, now)
    const ins = db.prepare('INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)')
    let i = 0
    for (const s of shares) if (s.amount > 0) ins.run(randomUUID(), entryId, s.account, 'DEBIT', s.amount, 'PPh disetor', i++)
    ins.run(randomUUID(), entryId, bankAccountId, 'CREDIT', amount, 'Pembayaran PPh', i)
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

export function registerUnifikasiHandlers() {
  const db = () => getDb()

  ipcMain.handle('unifikasi:spt-masa', (_e, companyId: string, masa: string, today: string) => {
    if (!isIsoDate(today)) throw new Error('Tanggal hari ini tidak valid.')
    return unifikasiReport(db(), companyId, masa, today)
  })

  ipcMain.handle('unifikasi:record-deposit', (_e, companyId: string, masa: string, date: string, amount: number, bankAccountId: string, reference: string | null, today: string) =>
    recordUnifikasiDeposit(db(), companyId, masa, date, Number(amount), bankAccountId, reference, today))

  ipcMain.handle('unifikasi:export-spt', async (_e, companyId: string, masa: string, today: string) => {
    const r = unifikasiReport(db(), companyId, masa, today)
    const company = db().prepare('SELECT name FROM companies WHERE id = ?').get(companyId) as { name: string } | undefined
    const wb = new ExcelJS.Workbook(); wb.creator = 'Ledgr'
    const sheet = newSheet(wb, 'SPT Masa Unifikasi', [30, 26, 16, 18, 18, 22, 22])
    addTitleBlock(sheet, 7, company?.name ?? 'Perusahaan', 'KERTAS KERJA SPT MASA PPh UNIFIKASI (PPh 23 / 4(2) DIPOTONG)', `Masa Pajak: ${masa}`, '(Dalam Rupiah) — kertas kerja internal, bukan file impor Coretax; SPT Masa dibuat di Coretax dari bukti potong yang terbit')
    const kv = (k: string, v: string | number | null, money = false) => { const row = sheet.addRow([k, v ?? '']); if (money) row.getCell(2).numFmt = CURRENCY_FMT }
    kv('Jatuh tempo setor', r.dueDeposit); kv('Jatuh tempo lapor', r.dueReport)
    kv('Jumlah pemotongan', r.count); kv('Total DPP', r.base, true); kv('PPh dipotong', r.tax, true)
    kv('PPh disetor', r.payment.paid, true); kv('Sisa yang harus disetor', r.payment.outstanding, true)
    kv('Status setoran', STATUS_LABEL[r.payment.status]); kv('Tanggal setor terakhir', r.payment.lastPaymentDate)
    kv('Bukti potong terbit / jumlah', `${r.issued} / ${r.count}`)
    kv('PPh menurut jurnal (kredit akun utang PPh)', r.ledger.postedCredits, true); kv('Selisih dengan rekap pemotongan', r.ledger.difference, true)
    sheet.addRow([])
    addColumnHeaders(sheet, ['Jenis', 'Pasal', 'Kode objek pajak', 'Jumlah', 'DPP', 'PPh', 'Bukti potong terbit'])
    for (const g of r.groups) { const row = sheet.addRow([g.typeName, g.article === 'PPH23' ? 'PPh 23' : 'PPh 4(2)', g.code ?? '', g.count, g.base, g.tax, `${g.issued} / ${g.count}`]); for (const c of [5, 6]) row.getCell(c).numFmt = CURRENCY_FMT }
    sheet.addRow([]); addGrandTotal(sheet, 'TOTAL', [null, null, r.count, r.base, r.tax], 3)
    sheet.addRow([]); addColumnHeaders(sheet, ['Dipotong dari', 'Jenis', 'Tanggal', 'DPP', 'Tarif %', 'PPh', 'Nomor bukti potong'])
    for (const x of r.records) { const row = sheet.addRow([x.party ?? '', x.type, x.date, x.base, x.rate, x.tax, x.proofNumber ?? '']); for (const c of [4, 6]) row.getCell(c).numFmt = CURRENCY_FMT }
    if (r.payment.deposits.length) {
      sheet.addRow([]); addColumnHeaders(sheet, ['Setoran', 'Jurnal', 'Tanggal', 'Jumlah jurnal', 'Dipakai untuk masa ini', '', ''])
      for (const d of r.payment.deposits) { const row = sheet.addRow(['Setor PPh', d.entryNumber ?? '', d.date, d.amount, d.applied]); for (const c of [4, 5]) row.getCell(c).numFmt = CURRENCY_FMT }
    }
    if (r.notes.length) { sheet.addRow([]); for (const n of r.notes) sheet.addRow([`• ${n}`]) }
    const { filePath, canceled } = await dialog.showSaveDialog({ title: 'Simpan Kertas Kerja SPT Masa PPh Unifikasi', defaultPath: `SPT_Masa_Unifikasi_${masa}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
    if (canceled || !filePath) return { ok: false }
    fs.writeFileSync(filePath, Buffer.from(await wb.xlsx.writeBuffer()))
    return { ok: true, filePath }
  })
}
