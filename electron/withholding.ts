// Income-tax withholding (PPh 23 / PPh 4(2)) — pure helpers, no SQLite / Electron, so they can
// be unit-tested.
//
// Two directions are tracked:
//   WITHHELD  we deducted tax from a payment to a vendor and owe it to the tax office
//             (credit on a PPH_PAYABLE account)
//   RECEIVED  a customer deducted tax from a payment to us; it is a prepaid tax / credit
//             (debit on a PPH_PREPAID account)

export const PPH_PAYABLE = 'PPH_PAYABLE'
export const PPH_PREPAID = 'PPH_PREPAID'

export const ARTICLES = ['PPH23', 'PPH4_2'] as const
export type Article = (typeof ARTICLES)[number]

export type Direction = 'WITHHELD' | 'RECEIVED'

export function directionOf(subType: string | null | undefined): Direction | null {
  if (subType === PPH_PAYABLE) return 'WITHHELD'
  if (subType === PPH_PREPAID) return 'RECEIVED'
  return null
}

/** Journal side a withholding line sits on: payable → CREDIT, prepaid → DEBIT. */
export const sideOf = (d: Direction): 'DEBIT' | 'CREDIT' => (d === 'WITHHELD' ? 'CREDIT' : 'DEBIT')

const round = (n: number, dp: number) => {
  const f = 10 ** dp
  return Math.round((n + Number.EPSILON) * f) / f
}

/**
 * Rate actually applied, in percent. A recipient without NPWP is taxed at a higher rate
 * (for PPh 23 the statutory surcharge is 100%, i.e. multiplier 2); the multiplier is data in
 * the catalog, not a constant here, because it differs per tax type. A multiplier below 1
 * makes no sense and is ignored.
 */
export function effectiveRate(ratePercent: number, nonNpwpMultiplier: number, hasNpwp: boolean): number {
  const m = Number.isFinite(nonNpwpMultiplier) && nonNpwpMultiplier >= 1 ? nonNpwpMultiplier : 1
  return round(hasNpwp ? ratePercent : ratePercent * m, 4)
}

/** Tax on a base amount, to the cent (the user can still adjust the journal line). */
export function computeTax(base: number, ratePercent: number): number {
  if (!Number.isFinite(base) || !Number.isFinite(ratePercent) || base <= 0 || ratePercent < 0) return 0
  return round((base * ratePercent) / 100, 2)
}

/** The rate that produced `tax` from `base`, for display (effective, not statutory). */
export function impliedRate(base: number, tax: number): number {
  return base > 0 ? round((tax / base) * 100, 4) : 0
}

/** Tax period (masa pajak) of a payment date: 'YYYY-MM'. */
export const masaOf = (date: string) => date.slice(0, 7)

export function masaRange(masa: string): { from: string; to: string } {
  const [y, m] = masa.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${masa}-01`, to: `${masa}-${String(last).padStart(2, '0')}` }
}

export const isValidMasa = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}$/.test(s)) return false
  const m = +s.slice(5)
  return m >= 1 && m <= 12 && +s.slice(0, 4) >= 1990
}

// A non-NPWP recipient: no NPWP at all, or one that is not 15/16 digits.
export const hasValidNpwp = (npwp: string | null | undefined) => {
  const n = (npwp ?? '').replace(/\D/g, '').length
  return n === 15 || n === 16
}

export type TypeSeed = {
  article: Article
  name: string
  /** null = deliberately left for the user to fill in (not confirmed from a source). */
  rate: number | null
  multiplier: number
  note: string
  /** DJP tax object code (Coretax "Kode Objek Pajak"); omitted where one type spans several codes. */
  code?: string
}

// Starting catalog. ONLY rates and codes confirmed from DJP sources are filled in (the codes and rates
// below are checked against the REF sheet of DJP's "BPPU Excel to XML v.3" converter); anything else is
// left empty rather than guessed. A type that spans several DJP codes (the generic service and the
// interest/royalty types) has no code: add a specific type per code, since Coretax validates the rate
// against the code.
export const SEED_TYPES: TypeSeed[] = [
  { article: 'PPH23', name: 'PPh 23 — Jasa teknik, manajemen, konsultan, dan jasa lain', rate: 2, multiplier: 2, note: 'UU PPh Pasal 23; tarif 2% dari jumlah bruto; 100% lebih tinggi bila tanpa NPWP' },
  { article: 'PPH23', name: 'PPh 23 — Jasa konsultan', rate: 2, multiplier: 2, code: '24-104-03', note: 'Kode objek pajak 24-104-03' },
  { article: 'PPH23', name: 'PPh 23 — Jasa akuntansi, pembukuan, dan atestasi laporan keuangan', rate: 2, multiplier: 2, code: '24-104-06', note: 'Kode objek pajak 24-104-06' },
  { article: 'PPH23', name: 'PPh 23 — Jasa hukum', rate: 2, multiplier: 2, code: '24-104-07', note: 'Kode objek pajak 24-104-07' },
  { article: 'PPH23', name: 'PPh 23 — Jasa perancang (design)', rate: 2, multiplier: 2, code: '24-104-10', note: 'Kode objek pajak 24-104-10' },
  { article: 'PPH23', name: 'PPh 23 — Jasa software, hardware, atau sistem komputer (termasuk perawatan)', rate: 2, multiplier: 2, code: '24-104-24', note: 'Kode objek pajak 24-104-24' },
  { article: 'PPH23', name: 'PPh 23 — Jasa pembuatan dan/atau pengelolaan website', rate: 2, multiplier: 2, code: '24-104-25', note: 'Kode objek pajak 24-104-25' },
  { article: 'PPH23', name: 'PPh 23 — Sewa harta selain tanah dan/atau bangunan', rate: 2, multiplier: 2, code: '24-100-02', note: 'Tarif 2% dari jumlah bruto; sewa tanah/bangunan masuk PPh 4(2)' },
  { article: 'PPH23', name: 'PPh 23 — Bunga, royalti, hadiah/penghargaan, dividen (penerima badan)', rate: 15, multiplier: 2, note: 'Tarif 15% dari jumlah bruto; dividen ke orang pribadi masuk PPh 4(2)' },
  { article: 'PPH4_2', name: 'PPh 4(2) — Pelaksana konstruksi, kualifikasi kecil', rate: 1.75, multiplier: 1, code: '28-409-22', note: 'PP 9/2022' },
  { article: 'PPH4_2', name: 'PPh 4(2) — Pelaksana konstruksi, kualifikasi menengah/besar/spesialis', rate: 2.65, multiplier: 1, code: '28-409-24', note: 'PP 9/2022' },
  { article: 'PPH4_2', name: 'PPh 4(2) — Pelaksana konstruksi, tanpa sertifikat', rate: 4, multiplier: 1, code: '28-409-23', note: 'PP 9/2022' },
  { article: 'PPH4_2', name: 'PPh 4(2) — Konstruksi terintegrasi, bersertifikat badan usaha', rate: 2.65, multiplier: 1, code: '28-409-25', note: 'PP 9/2022' },
  { article: 'PPH4_2', name: 'PPh 4(2) — Konstruksi terintegrasi, tanpa sertifikat', rate: 4, multiplier: 1, code: '28-409-26', note: 'PP 9/2022' },
  { article: 'PPH4_2', name: 'PPh 4(2) — Konsultansi konstruksi, bersertifikat', rate: 3.5, multiplier: 1, code: '28-409-27', note: 'PP 9/2022' },
  { article: 'PPH4_2', name: 'PPh 4(2) — Konsultansi konstruksi, tanpa sertifikat', rate: 6, multiplier: 1, code: '28-409-28', note: 'PP 9/2022' },
  { article: 'PPH4_2', name: 'PPh 4(2) — Sewa tanah dan/atau bangunan', rate: 10, multiplier: 1, code: '28-403-02', note: 'Persewaan tanah dan/atau bangunan, tarif 10% dari jumlah bruto (REF DJP)' },
]
