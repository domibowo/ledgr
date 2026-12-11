import type { AccountType, NormalBalance } from '../../types/account.types'

/** A message in both languages: the parser runs outside any component, so the UI picks one with t(id, en). */
export type Msg = { id: string; en: string }

export type AccountImportRow = {
  /** Row number in the sheet (1-based), so a problem can be pointed out in the user's own file. */
  line: number
  code: string
  name: string
  type: AccountType
  normal_balance: NormalBalance
  is_active: 0 | 1
  /** new = will be created; exists = the code is already in this company (skipped); invalid = cannot be imported. */
  state: 'new' | 'exists' | 'invalid'
  issue?: Msg
}

export type AccountImportResult = { ok: true; rows: AccountImportRow[] } | { ok: false; error: Msg }

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ')

const HEADERS = {
  code: ['kode', 'kode akun', 'code', 'account code', 'no akun', 'no. akun'],
  name: ['nama akun', 'nama', 'name', 'account name', 'nama perkiraan'],
  type: ['tipe', 'type', 'jenis', 'tipe akun', 'account type'],
  normal: ['normal balance', 'saldo normal', 'normal', 'posisi normal'],
  active: ['aktif', 'active', 'status'],
}

const TYPES: Record<string, AccountType> = {
  asset: 'ASSET', aset: 'ASSET', harta: 'ASSET',
  liability: 'LIABILITY', kewajiban: 'LIABILITY', liabilitas: 'LIABILITY', utang: 'LIABILITY', hutang: 'LIABILITY',
  equity: 'EQUITY', ekuitas: 'EQUITY', modal: 'EQUITY',
  income: 'INCOME', revenue: 'INCOME', pendapatan: 'INCOME',
  expense: 'EXPENSE', beban: 'EXPENSE', biaya: 'EXPENSE',
}
const DEBIT = new Set(['debit', 'd', 'db', 'dr'])
const CREDIT = new Set(['kredit', 'credit', 'k', 'kr', 'cr'])
const YES = new Set(['ya', 'y', 'yes', 'aktif', 'active', '1', 'true'])
const NO = new Set(['tidak', 'tdk', 'no', 'n', 'nonaktif', 'tidak aktif', 'inactive', '0', 'false'])

const defaultSide = (t: AccountType): NormalBalance => (t === 'ASSET' || t === 'EXPENSE' ? 'DEBIT' : 'CREDIT')

/** Reads a chart of accounts from the cells of a sheet (header row anywhere in the first ten rows, columns in any order). */
export function parseAccountRows(aoa: unknown[][], existingCodes: Set<string>): AccountImportResult {
  const find = (cells: string[], names: string[]) => cells.findIndex(c => names.includes(c))

  let headerAt = -1
  let cols = { code: -1, name: -1, type: -1, normal: -1, active: -1 }
  for (let i = 0; i < Math.min(aoa.length, 10); i++) {
    const cells = (aoa[i] ?? []).map(norm)
    const c = { code: find(cells, HEADERS.code), name: find(cells, HEADERS.name), type: find(cells, HEADERS.type), normal: find(cells, HEADERS.normal), active: find(cells, HEADERS.active) }
    if (c.code >= 0 && c.name >= 0) { headerAt = i; cols = c; break }
  }
  if (headerAt < 0) return { ok: false, error: { id: 'Header tidak ditemukan. File harus punya kolom Kode, Nama Akun, dan Tipe (lihat template).', en: 'Header row not found. The file needs the columns Code, Account Name and Type (see the template).' } }
  if (cols.type < 0) return { ok: false, error: { id: 'Kolom Tipe tidak ditemukan. File harus punya kolom Kode, Nama Akun, dan Tipe (lihat template).', en: 'The Type column was not found. The file needs the columns Code, Account Name and Type (see the template).' } }

  const rows: AccountImportRow[] = []
  const seen = new Set<string>()
  for (let i = headerAt + 1; i < aoa.length; i++) {
    const r = aoa[i] ?? []
    if (r.every(c => String(c ?? '').trim() === '')) continue
    const code = String(r[cols.code] ?? '').trim()
    const name = String(r[cols.name] ?? '').trim()
    const typeText = norm(r[cols.type])
    const normalText = cols.normal >= 0 ? norm(r[cols.normal]) : ''
    const activeText = cols.active >= 0 ? norm(r[cols.active]) : ''
    const base = { line: i + 1, code, name }

    const bad = (issue: Msg): AccountImportRow => ({ ...base, type: 'ASSET', normal_balance: 'DEBIT', is_active: 1, state: 'invalid', issue })
    if (!code) { rows.push(bad({ id: 'Kode kosong', en: 'Code is empty' })); continue }
    if (!name) { rows.push(bad({ id: 'Nama akun kosong', en: 'Account name is empty' })); continue }
    const type = TYPES[typeText]
    if (!type) {
      const v = String(r[cols.type] ?? '').trim()
      rows.push(bad({ id: `Tipe "${v}" tidak dikenal (pakai Aset, Kewajiban, Ekuitas, Pendapatan, atau Beban)`, en: `Type "${v}" is not recognised (use Asset, Liability, Equity, Income or Expense)` }))
      continue
    }
    let normal_balance = defaultSide(type)
    if (normalText) {
      if (DEBIT.has(normalText)) normal_balance = 'DEBIT'
      else if (CREDIT.has(normalText)) normal_balance = 'CREDIT'
      else { const v = String(r[cols.normal]).trim(); rows.push(bad({ id: `Normal Balance "${v}" tidak dikenal (pakai Debit atau Kredit)`, en: `Normal Balance "${v}" is not recognised (use Debit or Credit)` })); continue }
    }
    let is_active: 0 | 1 = 1
    if (activeText) {
      if (YES.has(activeText)) is_active = 1
      else if (NO.has(activeText)) is_active = 0
      else { const v = String(r[cols.active]).trim(); rows.push(bad({ id: `Aktif "${v}" tidak dikenal (pakai Ya atau Tidak)`, en: `Active "${v}" is not recognised (use Yes or No)` })); continue }
    }
    if (seen.has(code)) { rows.push(bad({ id: 'Kode ganda di file ini', en: 'Duplicate code in this file' })); continue }
    seen.add(code)
    rows.push({ ...base, type, normal_balance, is_active, state: existingCodes.has(code) ? 'exists' : 'new' })
  }
  if (rows.length === 0) return { ok: false, error: { id: 'Tidak ada baris data di bawah header.', en: 'There are no data rows below the header.' } }
  return { ok: true, rows }
}
