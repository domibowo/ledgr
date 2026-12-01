import { ipcMain, dialog } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import ExcelJS from 'exceljs'
import { getDb } from '../db'
import { isIsoDate, controlKindOf } from '../subledger'
import { PPH_PAYABLE, PPH_PREPAID } from '../withholding'
import { isPtkpStatus, PTKP_STATUSES } from '../pph21'
import { computeLine, isActiveIn, isMasa, type Employee, type PayInputs, type Prior, type PayrollResult } from '../payroll'
import { snapshotEntry, logAudit } from './journal'
import { findLockingPeriod } from './periods'
import { newSheet, addTitleBlock, addColumnHeaders, addGrandTotal, CURRENCY_FMT } from '../excel-style'

type Db = ReturnType<typeof getDb>

type EmployeeRow = Employee & {
  company_id: string; base_salary: number; fixed_allowance: number; employer_insurance: number; employee_pension: number
  zakat: number; other_deduction: number; is_active: number; note: string | null
}
type DbEmployee = Omit<EmployeeRow, 'new_resident'> & { new_resident: number }

export type PayInputsFor = PayInputs & { employee_id: string }

const money = (v: unknown, label: string): number => {
  const n = v === null || v === undefined || v === '' ? 0 : Number(v)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label} harus berupa angka nol atau lebih.`)
  return n
}
const lastDay = (masa: string) => { const [y, m] = masa.split('-').map(Number); return `${masa}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` }
const asEmployee = (r: DbEmployee): EmployeeRow => ({ ...r, new_resident: !!r.new_resident })

/** What the same employee had in the year before this month: the opening balance plus the earlier runs. */
export function priorFor(db: Db, employeeId: string, masa: string, excludeRunId?: string | null): Prior {
  const year = Number(masa.slice(0, 4))
  const month = Number(masa.slice(5, 7))
  const p = { gross: 0, pension: 0, zakat: 0, tax: 0 }
  const covered = new Set<number>()
  const opening = db.prepare('SELECT * FROM employee_opening WHERE employee_id = ? AND year = ?').get(employeeId, year) as
    { through_month: number; gross: number; pension: number; zakat: number; tax: number } | undefined
  const through = opening ? opening.through_month : 0
  if (opening) {
    p.gross += opening.gross; p.pension += opening.pension; p.zakat += opening.zakat; p.tax += opening.tax
    for (let m = 1; m <= through; m++) covered.add(m)
  }
  const rows = db.prepare(`
    SELECT r.masa, l.gross, l.employee_pension, l.zakat, l.pph21
    FROM payroll_lines l JOIN payroll_runs r ON r.id = l.run_id
    WHERE l.employee_id = ? AND r.masa >= ? AND r.masa < ? AND (? IS NULL OR r.id != ?)
  `).all(employeeId, `${year}-01`, masa, excludeRunId ?? null, excludeRunId ?? null) as { masa: string; gross: number; employee_pension: number; zakat: number; pph21: number }[]
  for (const r of rows) {
    const m = Number(r.masa.slice(5, 7))
    if (m <= through || m >= month) continue // the opening balance already covers these months
    p.gross += r.gross; p.pension += r.employee_pension; p.zakat += r.zakat; p.tax += r.pph21
    covered.add(m)
  }
  return { ...p, coveredMonths: covered }
}

export type ComputedLine = PayInputsFor & PayrollResult & { employee_name: string; tin: string | null; ptkp_status: string }

/** Computes (without saving) the payroll of every employee who is on the payroll in `masa`. */
export function computeRun(db: Db, companyId: string, masa: string, inputs?: Partial<PayInputsFor>[], excludeRunId?: string | null): ComputedLine[] {
  if (!isMasa(masa)) throw new Error('Masa pajak tidak valid.')
  const employees = (db.prepare('SELECT * FROM employees WHERE company_id = ? AND is_active = 1 ORDER BY name COLLATE NOCASE').all(companyId) as DbEmployee[])
    .map(asEmployee).filter(e => isActiveIn(e, masa))
  const given = new Map((inputs ?? []).map(i => [String(i.employee_id), i]))
  return employees.map(e => {
    const g = given.get(e.id)
    const input: PayInputs = {
      base_salary: money(g?.base_salary ?? e.base_salary, `Gaji pokok ${e.name}`),
      allowance: money(g?.allowance ?? e.fixed_allowance, `Tunjangan ${e.name}`),
      overtime: money(g?.overtime, `Lembur ${e.name}`),
      bonus: money(g?.bonus, `Bonus/THR ${e.name}`),
      employer_insurance: money(g?.employer_insurance ?? e.employer_insurance, `Premi ditanggung perusahaan ${e.name}`),
      employee_pension: money(g?.employee_pension ?? e.employee_pension, `Iuran pensiun/JHT ${e.name}`),
      zakat: money(g?.zakat ?? e.zakat, `Zakat ${e.name}`),
      other_deduction: money(g?.other_deduction ?? e.other_deduction, `Potongan lain ${e.name}`),
    }
    const r = computeLine(e, masa, input, priorFor(db, e.id, masa, excludeRunId))
    return { employee_id: e.id, employee_name: e.name, tin: e.tin, ptkp_status: e.ptkp_status, ...input, ...r }
  })
}

const totals = (lines: { gross: number; cash?: number; pph21: number; netPay?: number; net_pay?: number; employee_pension: number; zakat: number; other_deduction: number; employer_insurance: number }[]) => ({
  count: lines.length,
  gross: lines.reduce((s, l) => s + l.gross, 0),
  pph21: lines.reduce((s, l) => s + l.pph21, 0),
  net: lines.reduce((s, l) => s + (l.netPay ?? l.net_pay ?? 0), 0),
  deductions: lines.reduce((s, l) => s + l.employee_pension + l.zakat + l.other_deduction + l.employer_insurance, 0),
})

export type PayrollSettings = { expense_account_id: string | null; pph21_account_id: string | null; deduction_account_id: string | null; pay_account_id: string | null }

function getSettings(db: Db, companyId: string): PayrollSettings {
  return (db.prepare('SELECT expense_account_id, pph21_account_id, deduction_account_id, pay_account_id FROM payroll_settings WHERE company_id = ?').get(companyId) as PayrollSettings | undefined)
    ?? { expense_account_id: null, pph21_account_id: null, deduction_account_id: null, pay_account_id: null }
}

function accountOk(db: Db, companyId: string, id: string | null, label: string, kind: 'expense' | 'pph21' | 'liability' | 'pay'): string | null {
  if (!id) return null
  const a = db.prepare('SELECT type, sub_type, is_active, is_header, name FROM accounts WHERE id = ? AND company_id = ?').get(id, companyId) as
    { type: string; sub_type: string | null; is_active: number; is_header: number; name: string } | undefined
  if (!a) throw new Error(`Akun untuk ${label} tidak ditemukan.`)
  if (a.is_active === 0 || a.is_header === 1) throw new Error(`Akun untuk ${label} (${a.name}) harus akun aktif yang bukan header.`)
  if (controlKindOf(a.sub_type)) throw new Error(`Akun untuk ${label} (${a.name}) adalah akun kontrol piutang/utang; pilih akun lain.`)
  if (kind === 'expense' && a.type !== 'EXPENSE') throw new Error(`Akun untuk ${label} harus bertipe beban.`)
  if ((kind === 'pph21' || kind === 'liability') && a.type !== 'LIABILITY') throw new Error(`Akun untuk ${label} harus bertipe kewajiban.`)
  if (kind === 'pph21' && (a.sub_type === PPH_PAYABLE || a.sub_type === PPH_PREPAID)) {
    throw new Error(`Akun untuk ${label} (${a.name}) dipakai untuk PPh 23/4(2). Pakai akun terpisah untuk PPh 21 agar rekap PPh 23/4(2) tetap cocok dengan Buku Besar.`)
  }
  if (kind === 'pay' && a.type !== 'ASSET' && a.type !== 'LIABILITY') throw new Error(`Akun untuk ${label} harus berupa kas/bank atau utang gaji.`)
  return id
}

/** Computes and stores the draft payroll of a month (replacing an earlier draft). */
export function saveRun(database: Db, companyId: string, masa: string, payDate: string | null, inputs: Partial<PayInputsFor>[]) {
  const db = () => database
    if (!isMasa(masa)) throw new Error('Masa pajak tidak valid.')
    const date = payDate || lastDay(masa)
    if (!isIsoDate(date)) throw new Error('Tanggal bayar tidak valid.')
    const existing = db().prepare('SELECT id, status FROM payroll_runs WHERE company_id = ? AND masa = ?').get(companyId, masa) as { id: string; status: string } | undefined
    if (existing?.status === 'POSTED') throw new Error(`Penggajian masa ${masa} sudah diposting dan tidak bisa diubah.`)
    const lines = computeRun(db(), companyId, masa, inputs, existing?.id)
    if (lines.length === 0) throw new Error('Tidak ada karyawan aktif pada masa ini. Tambahkan karyawan dulu.')
    const id = existing?.id ?? randomUUID()
    db().transaction(() => {
      if (existing) {
        db().prepare('DELETE FROM payroll_lines WHERE run_id = ?').run(id)
        db().prepare('UPDATE payroll_runs SET pay_date = ? WHERE id = ?').run(date, id)
      } else {
        db().prepare('INSERT INTO payroll_runs (id, company_id, masa, pay_date) VALUES (?, ?, ?, ?)').run(id, companyId, masa, date)
      }
      const ins = db().prepare(`
        INSERT INTO payroll_lines (id, run_id, employee_id, employee_name, tin, ptkp_status, category, base_salary, allowance, overtime, bonus, employer_insurance,
          gross, employee_pension, zakat, other_deduction, method, ter_rate, pph21, net_pay, detail)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const l of lines) {
        ins.run(randomUUID(), id, l.employee_id, l.employee_name, l.tin, l.ptkp_status, l.category, l.base_salary, l.allowance, l.overtime, l.bonus, l.employer_insurance,
          l.gross, l.employee_pension, l.zakat, l.other_deduction, l.method, l.terRate, l.pph21, l.netPay, l.detail ? JSON.stringify({ ...l.detail, warnings: l.warnings }) : (l.warnings.length ? JSON.stringify({ warnings: l.warnings }) : null))
      }
    })()
    return { ok: true, id }
}

/** Creates the (posted) journal of a draft payroll and locks the payroll. `opts.now` back-dates the timestamps (sample data). */
export function postRun(database: Db, runId: string, opts?: { now?: string }) {
  const db = () => database
    const run = db().prepare('SELECT * FROM payroll_runs WHERE id = ?').get(runId) as { id: string; company_id: string; masa: string; pay_date: string; status: string } | undefined
    if (!run) throw new Error('Penggajian tidak ditemukan.')
    if (run.status === 'POSTED') throw new Error('Penggajian ini sudah diposting.')
    const lines = db().prepare('SELECT * FROM payroll_lines WHERE run_id = ?').all(runId) as { gross: number; pph21: number; net_pay: number; employee_pension: number; zakat: number; other_deduction: number; employer_insurance: number }[]
    if (lines.length === 0) throw new Error('Penggajian ini tidak punya baris.')

    // The saved lines were computed from earlier months; recompute so a stale draft cannot be posted.
    const fresh = computeRun(db(), run.company_id, run.masa, db().prepare('SELECT * FROM payroll_lines WHERE run_id = ?').all(runId) as unknown as Partial<PayInputsFor>[], runId)
    const saved = db().prepare('SELECT employee_id, pph21 FROM payroll_lines WHERE run_id = ?').all(runId) as { employee_id: string; pph21: number }[]
    const stale = fresh.filter(f => saved.find(s => s.employee_id === f.employee_id)?.pph21 !== f.pph21)
    if (stale.length > 0) throw new Error(`Data bulan-bulan sebelumnya berubah sejak draf ini dihitung (${stale.map(s => s.employee_name).join(', ')}). Buka dan simpan ulang draf sebelum diposting.`)

    const s = getSettings(db(), run.company_id)
    if (!s.expense_account_id || !s.pph21_account_id || !s.pay_account_id) throw new Error('Akun penggajian belum diatur (beban gaji, utang PPh 21, dan akun pembayaran).')
    accountOk(db(), run.company_id, s.expense_account_id, 'beban gaji', 'expense')
    accountOk(db(), run.company_id, s.pph21_account_id, 'utang PPh 21', 'pph21')
    accountOk(db(), run.company_id, s.pay_account_id, 'pembayaran gaji', 'pay')
    const t = totals(lines.map(l => ({ ...l, netPay: l.net_pay })))
    if (t.deductions > 0 && !s.deduction_account_id) throw new Error('Ada iuran/potongan, tetapi akun utang potongan & iuran belum diatur.')
    if (t.deductions > 0) accountOk(db(), run.company_id, s.deduction_account_id, 'utang potongan & iuran', 'liability')

    const locked = findLockingPeriod(db(), run.company_id, run.pay_date)
    if (locked) throw new Error(`Tanggal bayar ${run.pay_date} berada di periode "${locked.name}" yang sudah ditutup.`)
    const entryNumber = `GAJI-${run.masa.replace('-', '')}`
    if (db().prepare('SELECT 1 FROM journal_entries WHERE company_id = ? AND entry_number = ?').get(run.company_id, entryNumber)) throw new Error(`Nomor jurnal ${entryNumber} sudah dipakai.`)

    type L = { account: string; type: 'DEBIT' | 'CREDIT'; amount: number; description: string }
    const out: L[] = [{ account: s.expense_account_id, type: 'DEBIT', amount: t.gross, description: 'Gaji, tunjangan, dan premi ditanggung perusahaan' }]
    if (t.pph21 !== 0) out.push({ account: s.pph21_account_id, type: t.pph21 > 0 ? 'CREDIT' : 'DEBIT', amount: Math.abs(t.pph21), description: 'PPh 21 yang dipotong' })
    if (t.deductions > 0) out.push({ account: s.deduction_account_id as string, type: 'CREDIT', amount: t.deductions, description: 'Iuran, zakat, dan potongan lain' })
    if (t.net > 0) out.push({ account: s.pay_account_id, type: 'CREDIT', amount: t.net, description: 'Gaji bersih dibayarkan' })
    const debit = out.filter(l => l.type === 'DEBIT').reduce((a, l) => a + l.amount, 0)
    const credit = out.filter(l => l.type === 'CREDIT').reduce((a, l) => a + l.amount, 0)
    if (Math.abs(debit - credit) > 0.005) throw new Error(`Jurnal penggajian tidak seimbang (selisih ${(debit - credit).toFixed(2)}).`)

    const entryId = randomUUID()
    const now = opts?.now ?? new Date().toISOString()
    db().transaction(() => {
      db().prepare(`
        INSERT INTO journal_entries (id, company_id, period_id, entry_number, date, description, reference, entry_type, is_posted, posted_at, created_by, created_at, updated_at)
        VALUES (?, ?, NULL, ?, ?, ?, ?, 'MANUAL', 0, NULL, NULL, ?, ?)
      `).run(entryId, run.company_id, entryNumber, run.pay_date, `Penggajian masa ${run.masa.slice(5)}/${run.masa.slice(0, 4)}`, entryNumber, now, now)
      const ins = db().prepare('INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)')
      out.forEach((l, i) => ins.run(randomUUID(), entryId, l.account, l.type, l.amount, l.description, i))
      logAudit(db(), { companyId: run.company_id, entityId: entryId, entryNumber, action: 'CREATE', before: null, after: snapshotEntry(db(), entryId) })
      const before = snapshotEntry(db(), entryId)
      db().prepare('UPDATE journal_entries SET is_posted = 1, posted_at = ?, updated_at = ? WHERE id = ?').run(now, now, entryId)
      logAudit(db(), { companyId: run.company_id, entityId: entryId, entryNumber, action: 'POST', before, after: snapshotEntry(db(), entryId) })
      db().prepare("UPDATE payroll_runs SET status = 'POSTED', entry_id = ?, posted_at = ? WHERE id = ?").run(entryId, now, runId)
    })()
    return { ok: true, entryId, entryNumber }
}

export function registerPayrollHandlers() {
  const db = () => getDb()

  // ── Employees ───────────────────────────────────────────────────────────────
  ipcMain.handle('payroll:employees', (_e, companyId: string) => {
    const rows = db().prepare('SELECT * FROM employees WHERE company_id = ? ORDER BY is_active DESC, name COLLATE NOCASE').all(companyId) as DbEmployee[]
    const opening = db().prepare('SELECT * FROM employee_opening WHERE employee_id IN (SELECT id FROM employees WHERE company_id = ?)').all(companyId) as { employee_id: string }[]
    return rows.map(r => ({ ...r, opening: opening.filter(o => o.employee_id === r.id) }))
  })

  ipcMain.handle('payroll:employee-upsert', (_e, row: Record<string, unknown>) => {
    const companyId = String(row.company_id)
    const name = String(row.name ?? '').trim()
    if (!name) throw new Error('Nama karyawan wajib diisi.')
    if (!isPtkpStatus(row.ptkp_status)) throw new Error(`Status PTKP harus salah satu dari ${PTKP_STATUSES.join(', ')}.`)
    const start = String(row.start_date ?? '')
    if (!isIsoDate(start)) throw new Error('Tanggal mulai bekerja tidak valid.')
    const end = row.end_date ? String(row.end_date) : null
    if (end && (!isIsoDate(end) || end < start)) throw new Error('Tanggal berhenti tidak valid atau lebih awal dari tanggal mulai.')
    const tin = String(row.tin ?? '').replace(/\D/g, '') || null
    if (tin && tin.length !== 15 && tin.length !== 16) throw new Error('NPWP harus 15 atau 16 digit, atau NIK 16 digit.')
    const id = String(row.id || randomUUID())
    const exists = db().prepare('SELECT company_id FROM employees WHERE id = ?').get(id) as { company_id: string } | undefined
    if (exists && exists.company_id !== companyId) throw new Error('Karyawan berasal dari perusahaan lain.')
    const v = {
      base_salary: money(row.base_salary, 'Gaji pokok'), fixed_allowance: money(row.fixed_allowance, 'Tunjangan tetap'),
      employer_insurance: money(row.employer_insurance, 'Premi ditanggung perusahaan'), employee_pension: money(row.employee_pension, 'Iuran pensiun/JHT'),
      zakat: money(row.zakat, 'Zakat'), other_deduction: money(row.other_deduction, 'Potongan lain'),
    }
    const opening = row.opening as { year?: unknown; through_month?: unknown; gross?: unknown; pension?: unknown; zakat?: unknown; tax?: unknown } | null | undefined
    let op: { year: number; through_month: number; gross: number; pension: number; zakat: number; tax: number } | null = null
    if (opening && (opening.gross || opening.tax || opening.pension || opening.zakat)) {
      const year = Number(opening.year), through = Number(opening.through_month)
      if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error('Tahun saldo awal tidak valid.')
      if (!Number.isInteger(through) || through < 1 || through > 11) throw new Error('Saldo awal berlaku sampai bulan 1–11 (bulan terakhir tahun itu dihitung dari penggajian).')
      op = { year, through_month: through, gross: money(opening.gross, 'Penghasilan bruto awal'), pension: money(opening.pension, 'Iuran awal'), zakat: money(opening.zakat, 'Zakat awal'), tax: money(opening.tax, 'PPh 21 awal') }
    }
    db().transaction(() => {
      if (exists) {
        db().prepare(`
          UPDATE employees SET name=?, tin=?, ptkp_status=?, start_date=?, end_date=?, new_resident=?, base_salary=?, fixed_allowance=?, employer_insurance=?,
            employee_pension=?, zakat=?, other_deduction=?, is_active=?, note=? WHERE id=?
        `).run(name, tin, row.ptkp_status, start, end, row.new_resident ? 1 : 0, v.base_salary, v.fixed_allowance, v.employer_insurance, v.employee_pension, v.zakat, v.other_deduction, row.is_active === 0 ? 0 : 1, String(row.note ?? '').trim() || null, id)
      } else {
        db().prepare(`
          INSERT INTO employees (id, company_id, name, tin, ptkp_status, start_date, end_date, new_resident, base_salary, fixed_allowance, employer_insurance,
            employee_pension, zakat, other_deduction, is_active, note)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, companyId, name, tin, row.ptkp_status, start, end, row.new_resident ? 1 : 0, v.base_salary, v.fixed_allowance, v.employer_insurance, v.employee_pension, v.zakat, v.other_deduction, row.is_active === 0 ? 0 : 1, String(row.note ?? '').trim() || null)
      }
      if (opening !== undefined) {
        db().prepare('DELETE FROM employee_opening WHERE employee_id = ?').run(id)
        if (op) db().prepare('INSERT INTO employee_opening (employee_id, year, through_month, gross, pension, zakat, tax) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, op.year, op.through_month, op.gross, op.pension, op.zakat, op.tax)
      }
    })()
    return { ok: true, id }
  })

  ipcMain.handle('payroll:employee-delete', (_e, id: string) => {
    const used = (db().prepare('SELECT COUNT(*) AS c FROM payroll_lines WHERE employee_id = ?').get(id) as { c: number }).c
    if (used > 0) throw new Error(`Karyawan ini ada di ${used} baris penggajian dan tidak bisa dihapus. Isi tanggal berhenti atau nonaktifkan saja.`)
    db().prepare('DELETE FROM employees WHERE id = ?').run(id)
    return { ok: true }
  })

  // ── Settings ────────────────────────────────────────────────────────────────
  ipcMain.handle('payroll:settings-get', (_e, companyId: string) => getSettings(db(), companyId))

  ipcMain.handle('payroll:settings-set', (_e, companyId: string, s: PayrollSettings) => {
    const expense = accountOk(db(), companyId, s.expense_account_id, 'beban gaji', 'expense')
    const pph = accountOk(db(), companyId, s.pph21_account_id, 'utang PPh 21', 'pph21')
    const ded = accountOk(db(), companyId, s.deduction_account_id, 'utang potongan & iuran', 'liability')
    const pay = accountOk(db(), companyId, s.pay_account_id, 'pembayaran gaji', 'pay')
    db().prepare(`
      INSERT INTO payroll_settings (company_id, expense_account_id, pph21_account_id, deduction_account_id, pay_account_id) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(company_id) DO UPDATE SET expense_account_id = excluded.expense_account_id, pph21_account_id = excluded.pph21_account_id,
        deduction_account_id = excluded.deduction_account_id, pay_account_id = excluded.pay_account_id
    `).run(companyId, expense, pph, ded, pay)
    return { ok: true }
  })

  // ── Runs ────────────────────────────────────────────────────────────────────
  ipcMain.handle('payroll:run-compute', (_e, companyId: string, masa: string, inputs?: Partial<PayInputsFor>[]) => {
    const existing = db().prepare('SELECT id, status FROM payroll_runs WHERE company_id = ? AND masa = ?').get(companyId, masa) as { id: string; status: string } | undefined
    const lines = computeRun(db(), companyId, masa, inputs, existing?.id)
    return { masa, lines, totals: totals(lines), existing: existing ?? null }
  })

  ipcMain.handle('payroll:run-save', (_e, companyId: string, masa: string, payDate: string | null, inputs: Partial<PayInputsFor>[]) => saveRun(db(), companyId, masa, payDate, inputs))

  ipcMain.handle('payroll:runs', (_e, companyId: string) => {
    return db().prepare(`
      SELECT r.id, r.masa, r.pay_date, r.status, r.entry_id, r.posted_at, je.entry_number,
        (SELECT COUNT(*) FROM payroll_lines WHERE run_id = r.id) AS count,
        (SELECT COALESCE(SUM(gross), 0) FROM payroll_lines WHERE run_id = r.id) AS gross,
        (SELECT COALESCE(SUM(pph21), 0) FROM payroll_lines WHERE run_id = r.id) AS pph21,
        (SELECT COALESCE(SUM(net_pay), 0) FROM payroll_lines WHERE run_id = r.id) AS net
      FROM payroll_runs r LEFT JOIN journal_entries je ON je.id = r.entry_id
      WHERE r.company_id = ? ORDER BY r.masa DESC
    `).all(companyId)
  })

  ipcMain.handle('payroll:run-get', (_e, runId: string) => {
    const run = db().prepare(`
      SELECT r.*, je.entry_number FROM payroll_runs r LEFT JOIN journal_entries je ON je.id = r.entry_id WHERE r.id = ?
    `).get(runId) as Record<string, unknown> | undefined
    if (!run) throw new Error('Penggajian tidak ditemukan.')
    const lines = (db().prepare('SELECT * FROM payroll_lines WHERE run_id = ? ORDER BY employee_name COLLATE NOCASE').all(runId) as (Record<string, unknown> & { detail: string | null })[])
      .map(l => ({ ...l, detail: l.detail ? JSON.parse(l.detail) : null }))
    return { ...run, lines }
  })

  ipcMain.handle('payroll:run-delete', (_e, runId: string) => {
    const run = db().prepare('SELECT status, masa FROM payroll_runs WHERE id = ?').get(runId) as { status: string; masa: string } | undefined
    if (!run) throw new Error('Penggajian tidak ditemukan.')
    if (run.status === 'POSTED') throw new Error('Penggajian yang sudah diposting tidak bisa dihapus. Koreksi lewat jurnal.')
    db().prepare('DELETE FROM payroll_runs WHERE id = ?').run(runId)
    return { ok: true }
  })

  ipcMain.handle('payroll:run-post', (_e, runId: string) => postRun(db(), runId))

  // ── Recap for the monthly PPh 21 return ─────────────────────────────────────
  ipcMain.handle('payroll:export-run', async (_e, runId: string) => {
    const run = db().prepare('SELECT r.*, c.name AS company_name FROM payroll_runs r JOIN companies c ON c.id = r.company_id WHERE r.id = ?').get(runId) as { masa: string; company_name: string } | undefined
    if (!run) throw new Error('Penggajian tidak ditemukan.')
    const lines = db().prepare('SELECT * FROM payroll_lines WHERE run_id = ? ORDER BY employee_name COLLATE NOCASE').all(runId) as Record<string, number | string | null>[]
    const wb = new ExcelJS.Workbook(); wb.creator = 'Ledgr'
    const sheet = newSheet(wb, 'Rekap PPh 21', [28, 20, 8, 8, 16, 9, 16, 16, 16])
    addTitleBlock(sheet, 9, run.company_name, 'REKAP PENGGAJIAN DAN PPh 21', `Masa Pajak: ${run.masa}`, '(Dalam Rupiah) — rekap internal, bukan file impor Coretax')
    addColumnHeaders(sheet, ['Nama', 'NPWP/NIK', 'PTKP', 'Kat. TER', 'Penghasilan bruto', 'Tarif %', 'PPh 21', 'Iuran & potongan', 'Gaji bersih'])
    for (const l of lines) {
      const row = sheet.addRow([l.employee_name, l.tin ?? '', l.ptkp_status, l.method === 'TER' ? l.category : 'Tahunan', l.gross, l.ter_rate ?? '', l.pph21, Number(l.employee_pension) + Number(l.zakat) + Number(l.other_deduction), l.net_pay])
      for (const c of [5, 7, 8, 9]) row.getCell(c).numFmt = CURRENCY_FMT
    }
    sheet.addRow([])
    addGrandTotal(sheet, 'TOTAL', [lines.reduce((s, l) => s + Number(l.gross), 0), null, lines.reduce((s, l) => s + Number(l.pph21), 0)], 4)
    const { filePath, canceled } = await dialog.showSaveDialog({ title: 'Simpan Rekap Penggajian', defaultPath: `Penggajian_${run.masa}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
    if (canceled || !filePath) return { ok: false }
    fs.writeFileSync(filePath, Buffer.from(await wb.xlsx.writeBuffer()))
    return { ok: true, filePath }
  })
}
