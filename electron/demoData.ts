// A complete, internally consistent demo company for trying every part of the app:
// "PT Nusantara Digital Solusi" — an IT consulting / custom-software firm in Jakarta, PKP,
// books for 1 Jan – 30 Nov 2026.
//
// Everything is built from explicit tables (no randomness) and written through the same
// building blocks the app itself uses (audit log, withholding records, settlements, recurring
// runs …), so each screen shows data that behaves like real data: journals balance, the
// receivable/payable sub-ledgers tie to the ledger, PPh records tie to the tax accounts, and
// some things are deliberately unfinished (overdue invoices, unposted drafts, missing proof
// numbers, pending recurring journals, unreconciled bank lines) because that is what real
// books look like.

import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { snapshotEntry } from './ipc/journal'
import { ensureCatalog, syncWithholdings } from './ipc/withholding'
import { addDays } from './subledger'
import { occurrenceAt } from './recurrence'
import { computeLine, isActiveIn, type Employee, type PayInputs, type Prior } from './payroll'
import { postRun, saveRun } from './ipc/payroll'

type Db = Database.Database

export const DEMO_COMPANY_NAME = 'PT Nusantara Digital Solusi (Contoh)'
export const DEMO_TODAY = '2026-11-30'
const YEAR = 2026

const pad = (n: number, width = 2) => String(n).padStart(width, '0')
const ymd = (m: number, d: number) => `${YEAR}-${pad(m)}-${pad(d)}`
const monthEnd = (m: number) => ymd(m, new Date(Date.UTC(YEAR, m, 0)).getUTCDate())
const ppn = (dpp: number) => Math.round(dpp * 0.11)
const pct = (base: number, rate: number) => Math.round((base * rate) / 100)

// ── Chart of accounts ───────────────────────────────────────────────────────────────────
type AccSpec = [key: string, code: string, name: string, type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE', nb: 'DEBIT' | 'CREDIT', sub: string | null]
export const DEMO_ACCOUNTS: AccSpec[] = [
  ['kasKecil', '1-1100', 'Kas Kecil', 'ASSET', 'DEBIT', 'CASH_BANK'],
  ['bca', '1-1200', 'Bank BCA — Operasional', 'ASSET', 'DEBIT', 'CASH_BANK'],
  ['mandiri', '1-1210', 'Bank Mandiri — Gaji & Pajak', 'ASSET', 'DEBIT', 'CASH_BANK'],
  ['ar', '1-1300', 'Piutang Usaha', 'ASSET', 'DEBIT', 'AR_CONTROL'],
  ['prepaid', '1-1500', 'Biaya Dibayar Dimuka', 'ASSET', 'DEBIT', null],
  ['ppnIn', '1-1600', 'PPN Masukan', 'ASSET', 'DEBIT', 'PPN_MASUKAN'],
  ['pphPre', '1-1700', 'PPh 23 Dibayar Dimuka', 'ASSET', 'DEBIT', 'PPH_PREPAID'],
  ['fxComp', '1-2100', 'Peralatan Komputer', 'ASSET', 'DEBIT', null],
  ['accComp', '1-2110', 'Akumulasi Penyusutan Peralatan Komputer', 'ASSET', 'CREDIT', null],
  ['fxFurn', '1-2200', 'Perabot & Peralatan Kantor', 'ASSET', 'DEBIT', null],
  ['accFurn', '1-2210', 'Akumulasi Penyusutan Perabot Kantor', 'ASSET', 'CREDIT', null],
  ['ap', '2-1100', 'Utang Usaha', 'LIABILITY', 'CREDIT', 'AP_CONTROL'],
  ['ppnOut', '2-1200', 'PPN Keluaran', 'LIABILITY', 'CREDIT', 'PPN_KELUARAN'],
  ['pph21', '2-1300', 'Utang PPh 21', 'LIABILITY', 'CREDIT', null],
  ['bpjsPay', '2-1400', 'Utang BPJS, Zakat & Potongan Karyawan', 'LIABILITY', 'CREDIT', null],
  ['pph23', '2-1310', 'Utang PPh 23', 'LIABILITY', 'CREDIT', 'PPH_PAYABLE'],
  ['capital', '3-1100', 'Modal Disetor', 'EQUITY', 'CREDIT', null],
  ['retained', '3-1200', 'Laba Ditahan', 'EQUITY', 'CREDIT', null],
  ['revCons', '4-1100', 'Pendapatan Jasa Konsultansi', 'INCOME', 'CREDIT', null],
  ['revDev', '4-1200', 'Pendapatan Pengembangan Software', 'INCOME', 'CREDIT', null],
  ['revLic', '4-1300', 'Pendapatan Lisensi & Langganan', 'INCOME', 'CREDIT', null],
  ['revInt', '4-2100', 'Pendapatan Bunga Bank', 'INCOME', 'CREDIT', null],
  ['expSalary', '5-1100', 'Beban Gaji & Tunjangan', 'EXPENSE', 'DEBIT', null],
  ['expRent', '5-2100', 'Beban Sewa Kantor', 'EXPENSE', 'DEBIT', null],
  ['expNet', '5-2200', 'Beban Internet & Utilitas', 'EXPENSE', 'DEBIT', null],
  ['expCloud', '5-2300', 'Beban Hosting & Cloud', 'EXPENSE', 'DEBIT', null],
  ['expSaaS', '5-2350', 'Beban Langganan Software', 'EXPENSE', 'DEBIT', null],
  ['expProf', '5-2400', 'Beban Jasa Profesional', 'EXPENSE', 'DEBIT', null],
  ['expTravel', '5-2500', 'Beban Perjalanan Dinas', 'EXPENSE', 'DEBIT', null],
  ['expOffice', '5-2600', 'Beban ATK & Perlengkapan', 'EXPENSE', 'DEBIT', null],
  ['expMkt', '5-2700', 'Beban Pemasaran', 'EXPENSE', 'DEBIT', null],
  ['expIns', '5-2800', 'Beban Asuransi', 'EXPENSE', 'DEBIT', null],
  ['expDep', '5-2900', 'Beban Penyusutan', 'EXPENSE', 'DEBIT', null],
  ['expBank', '5-3100', 'Beban Administrasi Bank', 'EXPENSE', 'DEBIT', null],
]

// ── Customers and vendors ───────────────────────────────────────────────────────────────
type PartySpec = { key: string; type: 'CUSTOMER' | 'VENDOR'; name: string; npwp: string | null; terms: number; email: string; phone: string; address: string; withholds?: boolean; short?: string }
export const DEMO_PARTIES: PartySpec[] = [
  { key: 'bs', type: 'CUSTOMER', name: 'PT Bank Sejahtera Digital', npwp: '01.771.234.5-092.000', terms: 30, email: 'ap@banksejahtera.co.id', phone: '021-5290-1100', address: 'Gedung Sejahtera Lt. 12, Jl. Jend. Sudirman Kav. 52, Jakarta Selatan', withholds: true, short: 'BSD' },
  { key: 'lp', type: 'CUSTOMER', name: 'PT Logistik Prima Nusantara', npwp: '02.456.789.0-411.000', terms: 45, email: 'finance@logistikprima.co.id', phone: '021-4602-7788', address: 'Jl. Raya Cakung Cilincing Km 3, Jakarta Utara', withholds: true, short: 'LPN' },
  { key: 'km', type: 'CUSTOMER', name: 'CV Kreasi Mandiri Retail', npwp: '03.112.998.7-441.000', terms: 30, email: 'admin@kreasimandiri.id', phone: '022-8811-3040', address: 'Jl. Braga No. 88, Bandung', withholds: true, short: 'KMR' },
  { key: 'se', type: 'CUSTOMER', name: 'PT Sinar Edukasi Teknologi', npwp: '04.221.665.3-063.000', terms: 30, email: 'keuangan@sinaredu.co.id', phone: '031-5567-2210', address: 'Jl. Basuki Rahmat No. 120, Surabaya', withholds: true, short: 'SET' },
  { key: 'yh', type: 'CUSTOMER', name: 'Yayasan Pendidikan Harapan Bangsa', npwp: '05.332.114.8-024.000', terms: 14, email: 'bendahara@harapanbangsa.or.id', phone: '0274-512-340', address: 'Jl. Kaliurang Km 6, Sleman, DI Yogyakarta' },
  { key: 'mk', type: 'CUSTOMER', name: 'PT Mitra Kesehatan Prima', npwp: '02.809.447.6-452.000', terms: 30, email: 'ap@mitrakesehatan.co.id', phone: '021-7183-9020', address: 'Jl. Fatmawati Raya No. 21, Jakarta Selatan', withholds: true, short: 'MKP' },
  { key: 'cloud', type: 'VENDOR', name: 'PT Cloud Nusantara Indonesia', npwp: '02.918.447.1-061.000', terms: 14, email: 'billing@cloudnusantara.id', phone: '021-2988-0010', address: 'Menara Data Lt. 5, Jl. HR Rasuna Said, Jakarta Selatan' },
  { key: 'net', type: 'VENDOR', name: 'PT Jaringan Data Utama', npwp: '01.554.321.9-043.000', terms: 14, email: 'cs@jaringandata.net.id', phone: '021-5084-1212', address: 'Jl. Gatot Subroto Kav. 21, Jakarta Selatan' },
  { key: 'sewa', type: 'VENDOR', name: 'PT Properti Cipta Graha', npwp: '03.882.100.4-022.000', terms: 7, email: 'tagihan@ciptagraha.co.id', phone: '021-5795-5000', address: 'Gedung Cipta Graha, Jl. TB Simatupang No. 15, Jakarta Selatan' },
  { key: 'collab', type: 'VENDOR', name: 'PT Aplikasi Kolaborasi Global', npwp: '02.100.775.3-077.000', terms: 14, email: 'invoice@kolaborasi.global', phone: '021-3000-4455', address: 'Wisma Digital Lt. 9, Jl. Kuningan Barat, Jakarta Selatan' },
  { key: 'kap', type: 'VENDOR', name: 'KAP Budi Santoso & Rekan', npwp: '04.337.882.6-091.000', terms: 30, email: 'engagement@kapbudisantoso.co.id', phone: '021-5200-3300', address: 'Jl. Panglima Polim Raya No. 40, Jakarta Selatan' },
  { key: 'pajak', type: 'VENDOR', name: 'Rina Wulandari, S.E., Ak. (Konsultan Pajak)', npwp: '3174056509880002', terms: 7, email: 'rina@konsultanpajak.id', phone: '0812-3456-7788', address: 'Jl. Tebet Barat Dalam No. 7, Jakarta Selatan' },
  { key: 'pandu', type: 'VENDOR', name: 'CV Pandu Kreatif Studio', npwp: null, terms: 14, email: 'halo@pandukreatif.id', phone: '0813-9988-2100', address: 'Jl. Kemang Selatan No. 3, Jakarta Selatan' },
  { key: 'atk', type: 'VENDOR', name: 'PT Karya Tulis Perkantoran', npwp: '01.223.667.2-413.000', terms: 14, email: 'order@karyatulis.co.id', phone: '021-6385-9090', address: 'Jl. Hayam Wuruk No. 60, Jakarta Barat' },
  { key: 'dpk', type: 'VENDOR', name: 'PT Digital Perkasa Komputer', npwp: '02.667.331.8-054.000', terms: 30, email: 'sales@digitalperkasa.co.id', phone: '021-6260-1818', address: 'ITC Mangga Dua Lt. 3, Jakarta Utara' },
  { key: 'interior', type: 'VENDOR', name: 'PT Interior Kantor Prima', npwp: '03.445.119.7-063.000', terms: 30, email: 'proyek@interiorprima.co.id', phone: '021-8690-7733', address: 'Jl. Raya Bekasi Km 22, Jakarta Timur' },
]

// ── The build plan: an ordered list of dated events, replayed chronologically ───────────────
type L = {
  acc: string; d?: number; c?: number; party?: string; desc?: string; key?: string
  wh?: { base: number; party?: string; proof?: string; proofDate?: string }
}
type Spec = { date: string; desc: string; ref?: string; type?: 'MANUAL' | 'ADJUSTMENT' | 'RECURRING'; number?: string; posted?: boolean; lines: L[] }
type Entry = { id: string; lines: Record<string, string>; date: string }

type Ctx = {
  db: Db; companyId: string
  acc: Record<string, string>
  party: Record<string, { id: string; terms: number; spec: PartySpec }>
  jasaTypeId: string
  employeeIds: Record<string, string>
  /** Vendors whose service has its own DJP tax object code (vendor key -> withholding type id). */
  whTypeByVendor: Record<string, string>
  seq: number
  refs: Record<string, Entry>
  remaining: Map<string, number>
  bca: { date: string; type: 'DEBIT' | 'CREDIT'; amount: number; lineId: string; entryId: string; desc: string }[]
  counts: { entries: number; posted: number; drafts: number; settlements: number; withheld: number; received: number }
}

type Event = { date: string; prio: number; n: number; run: (c: Ctx) => void }

// ── Employees and payroll ───────────────────────────────────────────────────────────────────
// Fictional people (the NIK numbers have a valid shape but belong to nobody). Salaries sum to roughly the
// Rp86 juta a month the books are tuned for; one person is hired in May, one leaves at the end of October,
// and March carries a THR, so every payroll path (TER, last month of a leaver) shows up in the data.
type EmployeeSpec = { key: string; name: string; position: string; tin: string; ptkp: string; start: string; end?: string; base: number; allowance: number; overtime?: Record<number, number> }
export const DEMO_EMPLOYEES: EmployeeSpec[] = [
  { key: 'andini', name: 'Andini Kusumawati', position: 'Finance Manager', tin: '3174026503880001', ptkp: 'K/1', start: '2023-02-01', base: 12_000_000, allowance: 2_000_000 },
  { key: 'bagas', name: 'Bagas Pratama', position: 'CTO', tin: '3175031201860002', ptkp: 'K/2', start: '2022-01-10', base: 15_000_000, allowance: 2_500_000 },
  { key: 'citra', name: 'Citra Maharani', position: 'Senior Developer', tin: '3173044707920003', ptkp: 'TK/0', start: '2023-06-01', base: 10_000_000, allowance: 1_000_000, overtime: { 6: 750_000, 9: 600_000 } },
  { key: 'dimas', name: 'Dimas Anggoro', position: 'Developer', tin: '3171052305900004', ptkp: 'K/0', start: '2024-03-01', base: 8_000_000, allowance: 500_000, overtime: { 4: 900_000, 8: 450_000 } },
  { key: 'eka', name: 'Eka Safitri', position: 'Developer', tin: '3172066110950005', ptkp: 'TK/0', start: '2024-08-15', base: 7_000_000, allowance: 500_000 },
  { key: 'fajar', name: 'Fajar Nugroho', position: 'Customer Success', tin: '3174071809910006', ptkp: 'K/1', start: '2024-11-01', base: 6_000_000, allowance: 500_000 },
  { key: 'gita', name: 'Gita Permata', position: 'Office Administrator', tin: '3175082204970007', ptkp: 'TK/0', start: '2025-02-03', base: 5_000_000, allowance: 500_000 },
  { key: 'hendra', name: 'Hendra Wijaya', position: 'Marketing Executive', tin: '3173091512840008', ptkp: 'K/3', start: '2022-09-01', base: 6_000_000, allowance: 500_000 },
  { key: 'indah', name: 'Indah Lestari', position: 'Business Analyst', tin: '3171101403980009', ptkp: 'TK/1', start: '2026-05-01', base: 8_000_000, allowance: 500_000 },
  { key: 'joko', name: 'Joko Santoso', position: 'Office Support', tin: '3172110707890010', ptkp: 'K/0', start: '2021-04-01', end: '2026-10-31', base: 5_500_000, allowance: 500_000 },
]
const THR_MONTH = 3

/** Monthly pay of one person: standing amounts, a THR of one month's base in March, and the odd overtime. */
function demoPay(e: EmployeeSpec, m: number): PayInputs {
  return {
    base_salary: e.base, allowance: e.allowance, overtime: e.overtime?.[m] ?? 0,
    bonus: m === THR_MONTH && e.start < `${YEAR}-02-01` ? e.base : 0,
    employer_insurance: Math.round(Math.min(e.base, 12_000_000) * 0.0454), // JKK 0,24% + JKM 0,3% + JKes 4%
    employee_pension: Math.round(e.base * 0.02 + Math.min(e.base, 10_000_000) * 0.01), // JHT 2% + JP 1%
    zakat: 0,
    other_deduction: Math.round(Math.min(e.base, 12_000_000) * 0.01), // BPJS Kesehatan 1%
  }
}
const asEmployee = (e: EmployeeSpec): Employee => ({ id: e.key, name: e.name, tin: e.tin, ptkp_status: e.ptkp, start_date: e.start, end_date: e.end ?? null, new_resident: false })

/** The payroll of Jan-Nov worked out with the same engine the app uses, so cash events can follow it. */
function payrollPlan() {
  const prior = new Map<string, { gross: number; pension: number; zakat: number; tax: number; covered: Set<number> }>()
  const months: { gross: number; tax: number; net: number; deductions: number }[] = []
  for (let m = 1; m <= 11; m++) {
    const masa = `${YEAR}-${pad(m)}`
    let gross = 0, tax = 0, net = 0, deductions = 0
    for (const e of DEMO_EMPLOYEES) {
      if (!isActiveIn(asEmployee(e), masa)) continue
      const pr = prior.get(e.key) ?? { gross: 0, pension: 0, zakat: 0, tax: 0, covered: new Set<number>() }
      const input = demoPay(e, m)
      const r = computeLine(asEmployee(e), masa, input, { ...pr, coveredMonths: pr.covered } as Prior)
      gross += r.gross; tax += r.pph21; net += r.netPay
      deductions += input.employee_pension + input.zakat + input.other_deduction + input.employer_insurance
      prior.set(e.key, { gross: pr.gross + r.gross, pension: pr.pension + input.employee_pension, zakat: pr.zakat + input.zakat, tax: pr.tax + r.pph21, covered: new Set([...pr.covered, m]) })
    }
    months.push({ gross, tax, net, deductions })
  }
  return months
}

function addEntry(c: Ctx, s: Spec): Entry {
  const debit = s.lines.reduce((t, l) => t + (l.d ?? 0), 0)
  const credit = s.lines.reduce((t, l) => t + (l.c ?? 0), 0)
  if (debit !== credit || debit === 0) throw new Error(`Data contoh tidak seimbang: "${s.desc}" (${s.date}) debit ${debit} ≠ kredit ${credit}`)
  if (s.date > DEMO_TODAY) throw new Error(`Tanggal data contoh melewati hari ini: ${s.desc} (${s.date})`)

  const id = randomUUID()
  const number = s.number ?? `JE-${YEAR}-${pad(++c.seq, 3)}`
  const createdAt = `${s.date}T08:00:00.000Z`
  const posted = s.posted !== false
  c.db.prepare(`
    INSERT INTO journal_entries (id, company_id, period_id, entry_number, date, description, reference, entry_type, is_posted, posted_at, created_by, created_at, updated_at)
    VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)
  `).run(id, c.companyId, number, s.date, s.desc, s.ref ?? null, s.type ?? 'MANUAL', createdAt, createdAt)

  const lines: Record<string, string> = {}
  const insLine = c.db.prepare(`
    INSERT INTO journal_lines (id, entry_id, account_id, type, amount, description, sort_order, party_id, due_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  const forSync: { id: string; account_id: string; type: string; amount: number; wh: { type_id: string; base: number; party_id: string | null } | null }[] = []
  s.lines.forEach((l, i) => {
    const lid = randomUUID()
    const accountId = c.acc[l.acc]
    if (!accountId) throw new Error(`Akun contoh tidak dikenal: ${l.acc}`)
    const type = l.d ? 'DEBIT' : 'CREDIT'
    const amount = (l.d ?? l.c) as number
    const p = l.party ? c.party[l.party] : undefined
    if (l.party && !p) throw new Error(`Pihak contoh tidak dikenal: ${l.party}`)
    const controlled = l.acc === 'ar' || l.acc === 'ap'
    insLine.run(lid, id, accountId, type, amount, l.desc ?? null, i, controlled && p ? p.id : null, controlled && p ? addDays(s.date, p.terms) : null)
    if (l.key) lines[l.key] = lid
    if (l.acc === 'bca') c.bca.push({ date: s.date, type, amount, lineId: lid, entryId: id, desc: s.desc })
    forSync.push({ id: lid, account_id: accountId, type, amount, wh: l.wh ? { type_id: (l.wh.party && c.whTypeByVendor[l.wh.party]) || c.jasaTypeId, base: l.wh.base, party_id: (l.wh.party ? c.party[l.wh.party] : p)?.id ?? null } : null })
  })
  syncWithholdings(c.db, { id, company_id: c.companyId, date: s.date }, forSync)
  s.lines.forEach((l, i) => {
    if (!l.wh) return
    if (l.wh.proof) c.db.prepare('UPDATE withholdings SET proof_number = ?, proof_date = ? WHERE entry_id = ? AND line_id = ?').run(l.wh.proof, l.wh.proofDate ?? null, id, forSync[i].id)
    if (l.acc === 'pph23') c.counts.withheld++; else c.counts.received++
  })

  const audit = c.db.prepare(`
    INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after, created_at)
    VALUES (?, ?, 'journal_entry', ?, ?, ?, ?, ?, ?)
  `)
  audit.run(randomUUID(), c.companyId, id, number, 'CREATE', null, JSON.stringify(snapshotEntry(c.db, id)), createdAt)
  if (posted) {
    const before = JSON.stringify(snapshotEntry(c.db, id))
    const postedAt = `${s.date}T08:05:00.000Z`
    c.db.prepare('UPDATE journal_entries SET is_posted = 1, posted_at = ?, updated_at = ? WHERE id = ?').run(postedAt, postedAt, id)
    audit.run(randomUUID(), c.companyId, id, number, 'POST', before, JSON.stringify(snapshotEntry(c.db, id)), postedAt)
    c.counts.posted++
  } else c.counts.drafts++
  c.counts.entries++

  // What is still open on each keyed line, so settlements can never over-allocate.
  for (const [k, lid] of Object.entries(lines)) { const sl = s.lines.find(x => x.key === k)!; c.remaining.set(lid, (sl.d ?? sl.c) as number) }
  return { id, lines, date: s.date }
}

// Settles part of an invoice line with part of a payment/receipt line (both entries posted).
function settle(c: Ctx, invoice: Entry, invKey: string, payment: Entry, payKey: string, partyKey: string, amount: number) {
  const o = invoice.lines[invKey], s = payment.lines[payKey]
  const ro = c.remaining.get(o) ?? 0, rs = c.remaining.get(s) ?? 0
  if (amount > ro || amount > rs) throw new Error(`Alokasi contoh melebihi sisa (${amount} > ${Math.min(ro, rs)})`)
  c.db.prepare('INSERT INTO settlements (id, company_id, party_id, origin_line_id, settling_line_id, amount, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), c.companyId, c.party[partyKey].id, o, s, amount, `${payment.date}T08:10:00.000Z`)
  c.remaining.set(o, ro - amount); c.remaining.set(s, rs - amount)
  c.counts.settlements++
}

// Sales invoices: [date, customer, description, revenue account, DPP, payment plan]
//   full:N      paid in full N days after the invoice
//   part:P:N    P% paid after N days, the rest still open
//   two:P:N1:N2 P% after N1 days, the remainder after N2 days
//   none        unpaid
const INVOICES: [string, string, string, string, number, string][] = [
  ['01-20', 'bs', 'Konsultansi arsitektur sistem — Termin 1', 'revCons', 60_000_000, 'full:28'],
  ['01-28', 'lp', 'Pengembangan modul tracking armada — Termin 1', 'revDev', 120_000_000, 'full:41'],
  ['02-05', 'km', 'Implementasi POS multi-cabang', 'revDev', 85_000_000, 'full:33'],
  ['02-18', 'bs', 'Konsultansi arsitektur sistem — Termin 2', 'revCons', 60_000_000, 'full:30'],
  ['02-25', 'yh', 'Lisensi portal akademik (tahunan)', 'revLic', 48_000_000, 'full:12'],
  ['03-10', 'se', 'Pengembangan aplikasi bimbel online', 'revDev', 150_000_000, 'two:50:35:78'],
  ['03-24', 'mk', 'Sistem rekam medis — Fase 1', 'revDev', 95_000_000, 'full:36'],
  ['04-07', 'bs', 'Pengelolaan keamanan siber (Q2)', 'revCons', 45_000_000, 'full:29'],
  ['04-21', 'lp', 'Pengembangan modul tracking armada — Termin 2', 'revDev', 120_000_000, 'full:52'],
  ['05-06', 'km', 'Dukungan & pemeliharaan POS (Q2)', 'revCons', 24_000_000, 'full:31'],
  ['05-19', 'mk', 'Sistem rekam medis — Fase 2', 'revDev', 95_000_000, 'full:44'],
  ['06-02', 'se', 'Lisensi platform e-learning', 'revLic', 36_000_000, 'full:27'],
  ['06-16', 'bs', 'Konsultansi transformasi digital', 'revCons', 75_000_000, 'full:33'],
  ['07-01', 'lp', 'Pemeliharaan aplikasi armada (semester 2)', 'revCons', 54_000_000, 'full:40'],
  ['07-14', 'yh', 'Pengembangan modul keuangan sekolah', 'revDev', 70_000_000, 'part:60:20'],
  ['07-29', 'km', 'Integrasi e-commerce', 'revDev', 66_000_000, 'full:30'],
  ['08-11', 'mk', 'Dukungan & pemeliharaan RME (Q3)', 'revCons', 30_000_000, 'full:35'],
  ['08-18', 'km', 'Pengembangan modul laporan penjualan', 'revDev', 40_000_000, 'none'],
  ['08-25', 'bs', 'Audit keamanan aplikasi mobile', 'revCons', 52_000_000, 'full:41'],
  ['09-08', 'se', 'Pengembangan fitur kuis adaptif', 'revDev', 88_000_000, 'part:40:30'],
  ['09-22', 'lp', 'Pengembangan dashboard analitik logistik', 'revDev', 110_000_000, 'full:50'],
  ['10-05', 'mk', 'Sistem rekam medis — Fase 3', 'revDev', 95_000_000, 'full:44'],
  ['10-14', 'km', 'Dukungan & pemeliharaan POS (Q4)', 'revCons', 24_000_000, 'none'],
  ['10-27', 'bs', 'Konsultansi tata kelola data', 'revCons', 68_000_000, 'full:25'],
  ['11-04', 'yh', 'Lisensi portal akademik — tambahan modul', 'revLic', 18_000_000, 'none'],
  ['11-10', 'bs', 'Pengelolaan keamanan siber (Q4)', 'revCons', 45_000_000, 'none'],
  ['11-18', 'lp', 'Pengembangan modul tracking armada — Termin 3', 'revDev', 130_000_000, 'none'],
  ['11-24', 'se', 'Lisensi platform e-learning — perpanjangan', 'revLic', 36_000_000, 'none'],
  ['01-08', 'mk', 'Konsultasi kebutuhan sistem rekam medis', 'revCons', 28_000_000, 'full:30'],
  ['02-12', 'lp', 'Workshop integrasi API armada', 'revCons', 22_000_000, 'full:38'],
  ['03-30', 'yh', 'Dukungan portal akademik (Q1)', 'revCons', 15_000_000, 'full:14'],
  ['05-27', 'se', 'Pelatihan tim pengembang klien', 'revCons', 18_000_000, 'full:29'],
  ['07-08', 'mk', 'Implementasi modul farmasi', 'revDev', 62_000_000, 'full:33'],
  ['08-04', 'yh', 'Dukungan portal akademik (Q3)', 'revCons', 15_000_000, 'full:16'],
  ['09-15', 'bs', 'Penetration test aplikasi internet banking', 'revCons', 64_000_000, 'full:34'],
  ['10-20', 'se', 'Pengembangan modul laporan nilai', 'revDev', 56_000_000, 'part:50:30'],
]

type Payable = { date: string; vendor: string; desc: string; ref: string; acc: string; dpp: number; vat: boolean; pphRate?: number; payDays?: number }

/** One payroll month, calculated and posted by the payroll module itself; its totals must equal the plan. */
function runPayroll(c: Ctx, m: number, planned: { gross: number; tax: number; net: number; deductions: number }) {
  const masa = `${YEAR}-${pad(m)}`
  const inputs = DEMO_EMPLOYEES.filter(e => isActiveIn(asEmployee(e), masa)).map(e => ({ employee_id: c.employeeIds[e.key], ...demoPay(e, m) }))
  const payDate = ymd(m, 25)
  const { id } = saveRun(c.db, c.companyId, masa, payDate, inputs)
  const at = `${payDate}T08:00:00.000Z`
  const { entryId } = postRun(c.db, id, { now: at })
  c.db.prepare("UPDATE audit_log SET created_at = ? WHERE entity_id = ? AND action = 'CREATE'").run(at, entryId)
  c.db.prepare("UPDATE audit_log SET created_at = ? WHERE entity_id = ? AND action = 'POST'").run(`${payDate}T08:05:00.000Z`, entryId)
  const t = c.db.prepare('SELECT SUM(gross) g, SUM(pph21) x, SUM(net_pay) n FROM payroll_lines WHERE run_id = ?').get(id) as { g: number; x: number; n: number }
  if (t.g !== planned.gross || t.x !== planned.tax || t.n !== planned.net) throw new Error(`Penggajian contoh ${masa} tidak sama dengan rencana: ${JSON.stringify(t)} vs ${JSON.stringify(planned)}`)
  c.counts.entries++; c.counts.posted++
}

function buildPlan(): { events: Event[]; ppnOut: number[]; ppnIn: number[]; pph23: number[]; payroll: { gross: number; tax: number; net: number; deductions: number }[] } {
  const events: Event[] = []
  const ppnOut = Array(13).fill(0), ppnIn = Array(13).fill(0), pph23 = Array(13).fill(0)
  const add = (date: string, prio: number, run: (c: Ctx) => void) => events.push({ date, prio, n: events.length, run })
  const monthOf = (date: string) => +date.slice(5, 7)

  // Opening balances: no fixed assets are carried in, so the fixed-asset register (all 2026
  // purchases) reconciles with the ledger exactly.
  add(ymd(1, 1), 0, c => addEntry(c, {
    date: ymd(1, 1), desc: 'Saldo awal per 1 Januari 2026',
    lines: [
      { acc: 'bca', d: 740_000_000 }, { acc: 'mandiri', d: 60_000_000 }, { acc: 'kasKecil', d: 5_000_000 },
      { acc: 'capital', c: 500_000_000 }, { acc: 'retained', c: 305_000_000 },
    ],
  }))

  // ── Sales and receipts ──────────────────────────────────────────────────────────────────
  const sorted = [...INVOICES].sort((a, b) => a[0].localeCompare(b[0]))
  sorted.forEach(([md, cust, desc, acc, dpp, plan], idx) => {
    const date = `${YEAR}-${md}`
    const vat = ppn(dpp), total = dpp + vat
    const ref = `INV/${YEAR}/${pad(idx + 1, 3)}`
    const key = `inv${idx}`
    ppnOut[monthOf(date)] += vat
    add(date, 1, c => {
      c.refs[key] = addEntry(c, {
        date, ref, desc: `${desc} — ${c.party[cust].spec.name}`,
        lines: [{ acc: 'ar', d: total, party: cust, key: 'ar' }, { acc: acc, c: dpp }, { acc: 'ppnOut', c: vat }],
      })
    })

    // Payments of this invoice
    const [kind, a, b, d2] = plan.split(':')
    const pays: { days: number; share: number; last: boolean }[] = []
    if (kind === 'full') pays.push({ days: +a, share: 1, last: true })
    else if (kind === 'part') pays.push({ days: +b, share: +a / 100, last: false })
    else if (kind === 'two') { pays.push({ days: +b, share: +a / 100, last: false }); pays.push({ days: +d2, share: 1 - +a / 100, last: true }) }
    let paidTotal = 0, paidWh = 0, paidBase = 0
    pays.forEach((p, k) => {
      const payDate = addDays(date, p.days)
      const amount = p.last && kind !== 'part' ? total - paidTotal : Math.round(total * p.share)
      const base = p.last && kind !== 'part' ? dpp - paidBase : Math.round(dpp * p.share)
      const wh = p.last && kind !== 'part' ? pct(dpp, 2) - paidWh : pct(base, 2)
      paidTotal += amount; paidWh += wh; paidBase += base
      add(payDate, 2, c => {
        const party = c.party[cust]
        const withholds = !!party.spec.withholds
        const proofed = payDate <= ymd(9, 30)
        const rc = addEntry(c, {
          date: payDate, desc: `Penerimaan ${ref} dari ${party.spec.name}${pays.length > 1 ? ` (${k + 1}/${pays.length})` : p.share < 1 ? ' (sebagian)' : ''}`,
          lines: [
            { acc: 'bca', d: withholds ? amount - wh : amount },
            ...(withholds ? [{ acc: 'pphPre', d: wh, wh: { base, party: cust, proof: proofed ? `BP-${party.spec.short}-${payDate.slice(5, 7)}${pad(idx + 1, 2)}` : undefined, proofDate: proofed ? addDays(payDate, 5) : undefined } }] : []),
            { acc: 'ar', c: amount, party: cust, key: 'arc' },
          ],
        })
        settle(c, c.refs[key], 'ar', rc, 'arc', cust, amount)
      })
    })
  })

  // ── Purchases from vendors (AP), optionally with PPh 23 withheld, and their payments ────
  const hosting = [18.2, 18.2, 19.5, 19.5, 19.5, 20.1, 20.1, 21.4, 21.4, 21.4, 22.0]
  const atkMonths: [number, number][] = [[1, 2.4], [3, 3.1], [5, 2.1], [7, 3.4], [9, 2.8], [11, 2.6]]
  const buys: Payable[] = [
    ...hosting.map((m, i): Payable => ({ date: ymd(i + 1, 3), vendor: 'cloud', desc: `Hosting & cloud ${pad(i + 1)}/${YEAR}`, ref: `CNI-${YEAR}-${pad(i + 1, 4)}`, acc: 'expCloud', dpp: Math.round(m * 1_000_000), vat: true, payDays: i + 1 <= 9 ? 12 : undefined })),
    ...Array.from({ length: 11 }, (_, i): Payable => ({ date: ymd(i + 1, 5), vendor: 'net', desc: `Internet dedicated ${pad(i + 1)}/${YEAR}`, ref: `JDU/${YEAR}/${pad(i + 1, 3)}`, acc: 'expNet', dpp: 3_500_000, vat: true, payDays: i + 1 <= 10 ? 10 : undefined })),
    ...atkMonths.map(([m, v], i): Payable => ({ date: ymd(m, 14), vendor: 'atk', desc: 'Pembelian ATK & perlengkapan kantor', ref: `KTP-${pad(m)}${pad(i + 1, 3)}`, acc: 'expOffice', dpp: Math.round(v * 1_000_000), vat: true, payDays: m <= 9 ? 14 : undefined })),
    { date: ymd(3, 12), vendor: 'kap', desc: 'Jasa audit laporan keuangan 2025', ref: 'KAP-2026-017', acc: 'expProf', dpp: 40_000_000, vat: true, pphRate: 2, payDays: 28 },
    { date: ymd(3, 31), vendor: 'pajak', desc: 'Jasa konsultan pajak — Triwulan I', ref: 'RW/2026/03', acc: 'expProf', dpp: 6_000_000, vat: false, pphRate: 2, payDays: 7 },
    { date: ymd(6, 30), vendor: 'pajak', desc: 'Jasa konsultan pajak — Triwulan II', ref: 'RW/2026/06', acc: 'expProf', dpp: 6_000_000, vat: false, pphRate: 2, payDays: 7 },
    { date: ymd(9, 30), vendor: 'pajak', desc: 'Jasa konsultan pajak — Triwulan III', ref: 'RW/2026/09', acc: 'expProf', dpp: 6_000_000, vat: false, pphRate: 2, payDays: 7 },
    // No NPWP → PPh 23 at twice the rate (4%).
    { date: ymd(6, 20), vendor: 'pandu', desc: 'Desain UI/UX aplikasi bimbel', ref: 'PKS-0620', acc: 'expProf', dpp: 15_000_000, vat: false, pphRate: 4, payDays: 10 },
    // Fixed assets (their register and depreciation are created further down).
    { date: ymd(1, 12), vendor: 'dpk', desc: 'Pembelian 8 laptop developer', ref: 'DPK/INV/0112', acc: 'fxComp', dpp: 144_000_000, vat: true, payDays: 20 },
    { date: ymd(3, 3), vendor: 'dpk', desc: 'Pembelian server rack', ref: 'DPK/INV/0303', acc: 'fxComp', dpp: 84_000_000, vat: true, payDays: 20 },
    { date: ymd(6, 10), vendor: 'interior', desc: 'Pengadaan meja & kursi kerja', ref: 'IKP/2026/061', acc: 'fxFurn', dpp: 36_000_000, vat: true, payDays: 20 },
    { date: ymd(8, 20), vendor: 'dpk', desc: 'Pembelian 6 monitor 27 inci', ref: 'DPK/INV/0820', acc: 'fxComp', dpp: 24_000_000, vat: true, payDays: 20 },
  ]
  buys.sort((a, b) => a.date.localeCompare(b.date))
  buys.forEach((p, idx) => {
    const vat = p.vat ? ppn(p.dpp) : 0
    const pph = p.pphRate ? pct(p.dpp, p.pphRate) : 0
    const net = p.dpp + vat - pph
    const key = `buy${idx}`
    const m = monthOf(p.date)
    ppnIn[m] += vat; pph23[m] += pph
    add(p.date, 1, c => {
      const proofed = p.date <= ymd(9, 30)
      c.refs[key] = addEntry(c, {
        date: p.date, ref: p.ref, desc: `${p.desc} — ${c.party[p.vendor].spec.name}`,
        lines: [
          { acc: p.acc, d: p.dpp },
          ...(vat ? [{ acc: 'ppnIn', d: vat }] : []),
          { acc: 'ap', c: net, party: p.vendor, key: 'ap' },
          ...(pph ? [{ acc: 'pph23', c: pph, wh: { base: p.dpp, party: p.vendor, proof: proofed ? `BPPU-${p.date.slice(0, 4)}${p.date.slice(5, 7)}-${pad(idx + 1, 4)}` : undefined, proofDate: proofed ? addDays(p.date, 3) : undefined } }] : []),
        ],
      })
    })
    if (p.payDays !== undefined) {
      const payDate = addDays(p.date, p.payDays)
      add(payDate, 2, c => {
        const pay = addEntry(c, { date: payDate, desc: `Pembayaran ${p.ref} ke ${c.party[p.vendor].spec.name}`, lines: [{ acc: 'ap', d: net, party: p.vendor, key: 'apd' }, { acc: 'bca', c: net }] })
        settle(c, c.refs[key], 'ap', pay, 'apd', p.vendor, net)
      })
    }
  })

  // ── Recurring journals (templates are created in seed(); their past runs happen here) ───
  // Sewa kantor (auto-posted, monthly from 5 Jan): the invoice is paid four days later.
  for (let k = 0; k < 10; k++) {
    const date = occurrenceAt({ frequency: 'MONTHLY', interval: 1, startDate: ymd(1, 5), endDate: null }, k)
    ppnIn[monthOf(date)] += 2_750_000
    add(date, 1, c => { c.refs[`rent${k}`] = runRecurring(c, 'rent', date, true) })
    const payDate = addDays(date, 4)
    add(payDate, 2, c => {
      const pay = addEntry(c, { date: payDate, desc: `Pembayaran sewa kantor ${pad(monthOf(date))}/${YEAR}`, lines: [{ acc: 'ap', d: 27_750_000, party: 'sewa', key: 'apd' }, { acc: 'bca', c: 27_750_000 }] })
      settle(c, c.refs[`rent${k}`], 'ap', pay, 'apd', 'sewa', 27_750_000)
    })
  }
  // Amortisasi asuransi (auto-posted, month-end from 31 Jan).
  for (let k = 0; k < 10; k++) {
    const date = occurrenceAt({ frequency: 'MONTHLY', interval: 1, startDate: ymd(1, 31), endDate: null }, k)
    add(date, 1, c => { runRecurring(c, 'insurance', date, true) })
  }
  // Langganan kolaborasi (drafts by design): Feb–Sep were posted by the user, Oct is still a draft.
  for (let k = 0; k < 9; k++) {
    const date = occurrenceAt({ frequency: 'MONTHLY', interval: 1, startDate: ymd(2, 1), endDate: null }, k)
    ppnIn[monthOf(date)] += 495_000
    const posted = k < 8
    add(date, 1, c => { c.refs[`saas${k}`] = runRecurring(c, 'saas', date, posted) })
    if (k < 7) { // Feb–Aug paid; Sep posted but unpaid (overdue); Oct draft
      const payDate = addDays(date, 8)
      add(payDate, 2, c => {
        const pay = addEntry(c, { date: payDate, desc: `Pembayaran langganan kolaborasi ${pad(monthOf(date))}/${YEAR}`, lines: [{ acc: 'ap', d: 4_995_000, party: 'collab', key: 'apd' }, { acc: 'bca', c: 4_995_000 }] })
        settle(c, c.refs[`saas${k}`], 'ap', pay, 'apd', 'collab', 4_995_000)
      })
    }
  }

  // ── Fixed-asset depreciation (one entry per asset per month, like the app's generator) ─────
  for (const a of ASSETS) {
    const start = +a.date.slice(5, 7)
    for (let m = start; m <= 10; m++) {
      add(monthEnd(m), 3, c => depreciate(c, a, m))
    }
  }

  // ── Direct bank payments and routine items ─────────────────────────────────────────────
  const direct = (date: string, acc: string, amount: number, desc: string) =>
    add(date, 2, c => addEntry(c, { date, desc, lines: [{ acc, d: amount }, { acc: 'bca', c: amount }] }))
  add(ymd(1, 15), 2, c => addEntry(c, { date: ymd(1, 15), desc: 'Premi asuransi tahunan (gedung & peralatan) — PT Asuransi Aman Sentosa', ref: 'POL-2026-0881', lines: [{ acc: 'prepaid', d: 12_000_000 }, { acc: 'bca', c: 12_000_000 }] }))
  direct(ymd(3, 18), 'expTravel', 4_800_000, 'Perjalanan dinas ke Surabaya — kick-off proyek bimbel online')
  direct(ymd(5, 12), 'expTravel', 7_200_000, 'Perjalanan dinas ke Bandung — implementasi POS cabang')
  direct(ymd(8, 7), 'expTravel', 12_500_000, 'Perjalanan dinas ke Yogyakarta — instalasi portal akademik')
  direct(ymd(10, 22), 'expTravel', 5_900_000, 'Perjalanan dinas ke Jakarta Utara — workshop armada')
  direct(ymd(3, 5), 'expMkt', 15_000_000, 'Iklan digital (Google Ads) — kampanye Q1')
  direct(ymd(6, 9), 'expMkt', 15_000_000, 'Iklan digital (Google Ads) — kampanye Q2')
  direct(ymd(9, 14), 'expMkt', 20_000_000, 'Sponsor konferensi teknologi pendidikan')

  for (let m = 1; m <= 11; m++) {
    const interest = [128_400, 131_250, 127_900, 133_600, 135_100, 129_800, 136_450, 138_200, 134_900, 137_300, 142_850][m - 1]
    if (m <= 10) {
      add(monthEnd(m), 2, c => addEntry(c, { date: monthEnd(m), desc: 'Bunga jasa giro BCA', lines: [{ acc: 'bca', d: interest }, { acc: 'revInt', c: interest }] }))
      add(monthEnd(m), 2, c => addEntry(c, { date: monthEnd(m), desc: 'Biaya administrasi bank BCA', lines: [{ acc: 'expBank', d: 15_000 }, { acc: 'bca', c: 15_000 }] }))
    }
  }

  // Payroll: transfer to the payroll account on the 20th, pay on the 25th (through the payroll module), deposit PPh 21 and the
  // contributions on the 10th of the next month.
  const payroll = payrollPlan()
  payroll.forEach((p, i) => {
    const m = i + 1
    add(ymd(m, 25), 2, c => runPayroll(c, m, p))
    if (m < 11) {
      add(ymd(m + 1, 10), 2, c => addEntry(c, {
        date: ymd(m + 1, 10), desc: `Setor PPh 21 masa ${pad(m)}/${YEAR}`, lines: [{ acc: 'pph21', d: p.tax }, { acc: 'mandiri', c: p.tax }],
      }))
      add(ymd(m + 1, 10), 2, c => addEntry(c, {
        date: ymd(m + 1, 10), desc: `Setor iuran BPJS & potongan karyawan masa ${pad(m)}/${YEAR}`, lines: [{ acc: 'bpjsPay', d: p.deductions }, { acc: 'mandiri', c: p.deductions }],
      }))
    }
  })
  // Tax deposits: PPh 23 withheld in month m is paid on the 10th of m+1; PPN is settled on the 28th of m+1.
  for (let m = 1; m <= 10; m++) if (pph23[m] > 0) add(ymd(m + 1, 10), 2, c => addEntry(c, {
    date: ymd(m + 1, 10), desc: `Setor PPh 23 masa ${pad(m)}/${YEAR}`, lines: [{ acc: 'pph23', d: pph23[m] }, { acc: 'mandiri', c: pph23[m] }],
  }))
  // The payroll account is topped up each month by exactly what it pays out that month.
  for (let m = 1; m <= 11; m++) {
    const out = payroll[m - 1].net + (m > 1 ? payroll[m - 2].tax + payroll[m - 2].deductions + pph23[m - 1] : 0)
    add(ymd(m, 20), 2, c => addEntry(c, { date: ymd(m, 20), desc: 'Transfer dana gaji & setoran pajak ke Mandiri', lines: [{ acc: 'mandiri', d: out }, { acc: 'bca', c: out }] }))
  }
  let carry = 0
  for (let m = 1; m <= 10; m++) {
    const out = ppnOut[m], avail = carry + ppnIn[m]
    if (out === 0) { carry = avail; continue }
    const use = Math.min(out, avail), pay = out - use
    carry = avail - use
    add(ymd(m + 1, 28), 3, c => addEntry(c, {
      date: ymd(m + 1, 28), desc: `Pelaporan & setor PPN masa ${pad(m)}/${YEAR}`,
      lines: [{ acc: 'ppnOut', d: out }, ...(use ? [{ acc: 'ppnIn', c: use }] : []), ...(pay ? [{ acc: 'bca', c: pay }] : [])],
    }))
  }

  return { events, ppnOut, ppnIn, pph23, payroll }
}

// ── Recurring templates and the entries they generate ──────────────────────────────────────
const TEMPLATES = {
  rent: { name: 'Sewa kantor Gedung Cipta Graha Lt. 8', start: ymd(1, 5), auto: 1, lines: [{ acc: 'expRent', d: 25_000_000 }, { acc: 'ppnIn', d: 2_750_000 }, { acc: 'ap', c: 27_750_000, party: 'sewa' }] as L[] },
  insurance: { name: 'Amortisasi premi asuransi tahunan', start: ymd(1, 31), auto: 1, lines: [{ acc: 'expIns', d: 1_000_000 }, { acc: 'prepaid', c: 1_000_000 }] as L[] },
  saas: { name: 'Langganan suite kolaborasi tim', start: ymd(2, 1), auto: 0, lines: [{ acc: 'expSaaS', d: 4_500_000 }, { acc: 'ppnIn', d: 495_000 }, { acc: 'ap', c: 4_995_000, party: 'collab' }] as L[] },
}
const templateIds: Record<string, string> = {}

function runRecurring(c: Ctx, which: keyof typeof TEMPLATES, date: string, posted: boolean): Entry {
  const t = TEMPLATES[which]
  const tid = templateIds[which]
  const e = addEntry(c, {
    date, desc: t.name, type: 'RECURRING', number: `BRL-${date.replace(/-/g, '')}-${tid.slice(0, 6)}`, posted,
    lines: t.lines.map((l, i) => ({ ...l, key: l.acc === 'ap' ? 'ap' : `l${i}` })),
  })
  c.db.prepare('INSERT INTO recurring_runs (id, template_id, run_date, entry_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(randomUUID(), tid, date, e.id, `${date}T08:00:00.000Z`)
  return e
}

// ── Fixed assets ────────────────────────────────────────────────────────────────────────────
type AssetSpec = { name: string; category: string; date: string; cost: number; life: number; asset: string; accum: string }
const ASSETS: AssetSpec[] = [
  { name: 'Laptop developer (8 unit)', category: 'Peralatan Komputer', date: ymd(1, 12), cost: 144_000_000, life: 48, asset: 'fxComp', accum: 'accComp' },
  { name: 'Server rack Dell PowerEdge', category: 'Peralatan Komputer', date: ymd(3, 3), cost: 84_000_000, life: 48, asset: 'fxComp', accum: 'accComp' },
  { name: 'Meja & kursi kerja (36 set)', category: 'Perabot Kantor', date: ymd(6, 10), cost: 36_000_000, life: 96, asset: 'fxFurn', accum: 'accFurn' },
  { name: 'Monitor 27 inci (6 unit)', category: 'Peralatan Komputer', date: ymd(8, 20), cost: 24_000_000, life: 48, asset: 'fxComp', accum: 'accComp' },
]
const assetIds = new Map<AssetSpec, string>()

function depreciate(c: Ctx, a: AssetSpec, month: number) {
  const id = assetIds.get(a)!
  const amount = a.cost / a.life
  const date = monthEnd(month)
  const e = addEntry(c, {
    date, type: 'ADJUSTMENT', number: `PENYST-${YEAR}${pad(month)}-${id.slice(0, 6)}`, ref: a.name,
    desc: `Penyusutan ${a.name} — ${month}/${YEAR}`,
    lines: [{ acc: 'expDep', d: amount, desc: `Beban penyusutan ${a.name}` }, { acc: a.accum, c: amount, desc: `Akumulasi penyusutan ${a.name}` }],
  })
  c.db.prepare('INSERT INTO depreciation_entries (id, asset_id, period_month, period_year, amount, journal_entry_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), id, month, YEAR, amount, e.id)
}

// ── Budget for 2026 ────────────────────────────────────────────────────────────────────────
const BUDGET: Record<string, (m: number) => number> = {
  revCons: () => 65_000_000, revDev: () => 105_000_000, revLic: () => 12_000_000, revInt: () => 130_000,
  expSalary: m => (m <= 6 ? 86_000_000 : 91_000_000), expRent: () => 25_000_000, expNet: () => 3_500_000,
  expCloud: () => 20_000_000, expSaaS: m => (m >= 2 ? 4_500_000 : 0), expProf: () => 6_000_000, expTravel: () => 6_000_000,
  expOffice: () => 3_000_000, expMkt: () => 9_000_000, expIns: () => 1_000_000,
  expDep: m => (m < 3 ? 3_000_000 : m < 6 ? 4_750_000 : m < 8 ? 5_125_000 : 5_625_000), expBank: () => 15_000,
}

export type DemoSummary = {
  companyId: string; accounts: number; parties: number; entries: number; posted: number; drafts: number
  settlements: number; withheld: number; received: number; recurringTemplates: number; assets: number; budgetLines: number; statementLines: number; closedPeriods: number
  employees: number; payrollRuns: number
}

export function seedDemoCompany(db: Db): DemoSummary {
  const exists = db.prepare('SELECT 1 FROM companies WHERE name = ?').get(DEMO_COMPANY_NAME)
  if (exists) throw new Error('Perusahaan contoh sudah ada. Hapus dulu lewat menu Perusahaan jika ingin membuatnya ulang.')

  const now = new Date().toISOString()
  const companyId = randomUUID()
  db.prepare(`
    INSERT INTO companies (id, name, legal_name, npwp, address, phone, email, currency, fiscal_year_start, tax_rate, pph_scheme, is_active, created_at, updated_at)
    VALUES (?, ?, 'PT Nusantara Digital Solusi', '09.512.774.3-014.000', 'Menara Kuningan Lt. 18, Jl. HR Rasuna Said Kav. C-11, Jakarta Selatan 12940', '021-5790-2288', 'finance@nusantaradigital.co.id', 'IDR', 1, 11, 'NORMAL_11', 1, ?, ?)
  `).run(companyId, DEMO_COMPANY_NAME, now, now)

  const acc: Record<string, string> = {}
  const insAcc = db.prepare(`
    INSERT INTO accounts (id, company_id, code, name, name_en, type, sub_type, parent_id, is_header, normal_balance, description, is_active, created_at)
    VALUES (?, ?, ?, ?, NULL, ?, ?, NULL, 0, ?, NULL, 1, ?)
  `)
  for (const [key, code, name, type, nb, sub] of DEMO_ACCOUNTS) { acc[key] = randomUUID(); insAcc.run(acc[key], companyId, code, name, type, sub, nb, now) }

  const party: Ctx['party'] = {}
  const insParty = db.prepare(`
    INSERT INTO parties (id, company_id, type, name, npwp, address, email, phone, payment_terms_days, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `)
  for (const p of DEMO_PARTIES) { const id = randomUUID(); party[p.key] = { id, terms: p.terms, spec: p }; insParty.run(id, companyId, p.type, p.name, p.npwp, p.address, p.email, p.phone, p.terms, now, now) }

  const catalog = ensureCatalog(db, companyId)
  const jasa = catalog.find(t => t.name.includes('Jasa teknik'))
  const typeNamed = (needle: string) => catalog.find(t => t.name.includes(needle))?.id
  const whTypeByVendor: Record<string, string> = {}
  for (const [vendor, needle] of [['kap', 'Jasa akuntansi'], ['pajak', 'Jasa konsultan'], ['pandu', 'Jasa perancang']] as const) {
    const id = typeNamed(needle)
    if (id) whTypeByVendor[vendor] = id
  }
  if (!jasa) throw new Error('Katalog pemotongan PPh tidak ditemukan.')

  // Recurring templates (their past runs are created by the plan below).
  const insTpl = db.prepare(`
    INSERT INTO recurring_templates (id, company_id, name, description, frequency, interval_n, start_date, end_date, auto_post, is_active, created_at, updated_at)
    VALUES (?, ?, ?, NULL, 'MONTHLY', 1, ?, NULL, ?, 1, ?, ?)
  `)
  const insTplLine = db.prepare('INSERT INTO recurring_template_lines (id, template_id, account_id, type, amount, description, sort_order, party_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)')
  for (const [key, t] of Object.entries(TEMPLATES)) {
    const id = randomUUID(); templateIds[key] = id
    insTpl.run(id, companyId, t.name, t.start, t.auto, now, now)
    t.lines.forEach((l, i) => insTplLine.run(randomUUID(), id, acc[l.acc], l.d ? 'DEBIT' : 'CREDIT', (l.d ?? l.c) as number, i, l.party ? party[l.party].id : null))
  }

  const insAsset = db.prepare(`
    INSERT INTO fixed_assets (id, company_id, name, category, asset_account_id, depreciation_account_id, accum_depr_account_id, acquisition_date, acquisition_cost, salvage_value, useful_life_months, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1)
  `)
  for (const a of ASSETS) { const id = randomUUID(); assetIds.set(a, id); insAsset.run(id, companyId, a.name, a.category, acc[a.asset], acc.expDep, acc[a.accum], a.date, a.cost, a.life) }

  // Employees and the accounts payroll posts to.
  const employeeIds: Record<string, string> = {}
  const insEmp = db.prepare(`
    INSERT INTO employees (id, company_id, name, position, tin, ptkp_status, start_date, end_date, new_resident, base_salary, fixed_allowance, employer_insurance, employee_pension, zakat, other_deduction, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?, 1, ?)
  `)
  for (const e of DEMO_EMPLOYEES) {
    const id = randomUUID(); employeeIds[e.key] = id
    const p = demoPay(e, 1)
    insEmp.run(id, companyId, e.name, e.position, e.tin, e.ptkp, e.start, e.end ?? null, e.base, e.allowance, p.employer_insurance, p.employee_pension, p.other_deduction, `${e.start}T08:00:00.000Z`)
  }
  db.prepare('INSERT INTO payroll_settings (company_id, expense_account_id, pph21_account_id, deduction_account_id, pay_account_id) VALUES (?, ?, ?, ?, ?)')
    .run(companyId, acc.expSalary, acc.pph21, acc.bpjsPay, acc.mandiri)

  // Replay the plan chronologically (stable: same-day items run by priority, then plan order).
  const plan = buildPlan()
  const ctx: Ctx = { db, companyId, acc, party, jasaTypeId: jasa.id, employeeIds, whTypeByVendor, seq: 0, refs: {}, remaining: new Map(), bca: [], counts: { entries: 0, posted: 0, drafts: 0, settlements: 0, withheld: 0, received: 0 } }
  plan.events.sort((a, b) => a.date.localeCompare(b.date) || a.prio - b.prio || a.n - b.n).forEach(e => e.run(ctx))

  // Budget lines for the whole year.
  const insBudget = db.prepare('INSERT INTO budget_lines (id, company_id, account_id, period_month, period_year, amount, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  let budgetLines = 0
  for (const [key, f] of Object.entries(BUDGET)) for (let m = 1; m <= 12; m++) { insBudget.run(randomUUID(), companyId, acc[key], m, YEAR, f(m), now, now); budgetLines++ }

  // Bank statement for BCA, Sep–Nov: September and October are reconciled, November was just imported. A few
  // journal items are not on the statement yet (outstanding) and a few statement items were
  // never booked (interest tax, fees).
  const stmt = ctx.bca.filter(l => l.date >= ymd(9, 1)).sort((a, b) => a.date.localeCompare(b.date))
  const insStmt = db.prepare('INSERT INTO bank_statement_lines (id, company_id, account_id, date, description, amount, matched_line_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  let statementLines = 0
  stmt.forEach((l, i) => {
    if (i % 6 === 5) return                       // outstanding: booked, not on the statement yet
    const shifted = i % 7 === 3                   // cleared a day later: needs a manual match
    const date = shifted ? addDays(l.date, 1) : l.date
    const text = `${l.type === 'DEBIT' ? 'TRSF E-BANKING CR' : 'TRSF E-BANKING DB'} ${l.desc.replace(/^(Penerimaan|Pembayaran)\s+/, '').slice(0, 48).toUpperCase()}`
    const matched = l.date < ymd(11, 1) && !shifted ? l.lineId : null
    insStmt.run(randomUUID(), companyId, acc.bca, date, text, l.type === 'DEBIT' ? l.amount : -l.amount, matched, `${date}T00:00:00.000Z`)
    statementLines++
  })
  for (const [date, text, amount] of [[ymd(9, 30), 'PAJAK BUNGA JASA GIRO', -26_980], [ymd(10, 31), 'PAJAK BUNGA JASA GIRO', -27_460], [ymd(11, 30), 'BUNGA JASA GIRO', 142_850], [ymd(11, 30), 'BIAYA ADM', -15_000]] as [string, string, number][]) {
    insStmt.run(randomUUID(), companyId, acc.bca, date, text, amount, null, `${date}T00:00:00.000Z`); statementLines++
  }

  // Periods: Jan–Sep closed, Oct–Dec open.
  const insPeriod = db.prepare('INSERT INTO periods (id, company_id, name, start_date, end_date, is_closed, closed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
  let closed = 0
  for (let m = 1; m <= 12; m++) {
    const isClosed = m <= 9
    const closedAt = isClosed ? `${YEAR}-${pad(m + 1)}-07T09:00:00.000Z` : null
    const id = randomUUID()
    insPeriod.run(id, companyId, `${MONTH_NAMES[m - 1]} ${YEAR}`, ymd(m, 1), monthEnd(m), isClosed ? 1 : 0, closedAt, now)
    if (isClosed) {
      closed++
      db.prepare(`INSERT INTO audit_log (id, company_id, entity_type, entity_id, entry_number, action, snapshot_before, snapshot_after, created_at) VALUES (?, ?, 'period', ?, ?, 'POST', ?, ?, ?)`)
        .run(randomUUID(), companyId, id, `${MONTH_NAMES[m - 1]} ${YEAR}`, JSON.stringify({ is_closed: 0 }), JSON.stringify({ is_closed: 1, closed_at: closedAt }), closedAt)
    }
  }

  return {
    companyId, accounts: DEMO_ACCOUNTS.length, parties: DEMO_PARTIES.length, ...ctx.counts,
    recurringTemplates: Object.keys(TEMPLATES).length, assets: ASSETS.length, budgetLines, statementLines, closedPeriods: closed,
    employees: DEMO_EMPLOYEES.length, payrollRuns: (db.prepare('SELECT COUNT(*) c FROM payroll_runs WHERE company_id = ?').get(companyId) as { c: number }).c,
  }
}
