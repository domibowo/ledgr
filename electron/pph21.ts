// PPh 21 on employee pay (Pegawai Tetap): the monthly effective-rate method (TER) for every month but the
// last, and the annual calculation on Pasal 17(1)(a) rates in the last month. Pure functions, no database.
//
// Sources, all read from the official texts (scans, OCR'd and cross-checked against the worked examples in
// the regulations themselves, which are the unit tests):
//  - PP 58/2023 and its Lampiran: the TER tables (A, B, C) and which PTKP status uses which category.
//  - PMK 168/2023: what counts as income, biaya jabatan (5%, at most Rp500.000 a month / Rp6.000.000 a
//    year), deductible pension/old-age contributions and mandatory zakat, PTKP, the last-month calculation,
//    and the annualised calculation for people who start or stop partway through the year.
//  - UU PPh Pasal 17(1)(a) as amended by UU HPP: 5% / 15% / 25% / 30% / 35% (thresholds are visible in the
//    PMK 168/2023 worked examples).
//
// NOT covered: employees whose tax the employer bears (tunjangan pajak / gross-up), PPh 21 on non-employees,
// severance and pension payouts, daily workers, and the K/I (spouse income combined) status.

export const PTKP_STATUSES = ['TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3'] as const
export type PtkpStatus = (typeof PTKP_STATUSES)[number]
export type TerCategory = 'A' | 'B' | 'C'

const PTKP_SELF = 54_000_000
const PTKP_MARRIED = 4_500_000
const PTKP_DEPENDENT = 4_500_000

export const isPtkpStatus = (s: unknown): s is PtkpStatus => (PTKP_STATUSES as readonly unknown[]).includes(s)

/** Yearly PTKP: self, plus married, plus Rp4.500.000 per dependent (up to 3). Values match the PMK 168/2023 examples (K/0 58,5 jt; K/3 72 jt). */
export function ptkpAmount(status: PtkpStatus): number {
  const dependents = Number(status.slice(-1))
  return PTKP_SELF + (status.startsWith('K/') ? PTKP_MARRIED : 0) + PTKP_DEPENDENT * dependents
}

/** PP 58/2023 Pasal 2(4): A = TK/0, TK/1, K/0; B = TK/2, TK/3, K/1, K/2; C = K/3. */
export function terCategory(status: PtkpStatus): TerCategory {
  if (status === 'K/3') return 'C'
  if (status === 'TK/0' || status === 'TK/1' || status === 'K/0') return 'A'
  return 'B'
}

type Band = [upTo: number, ratePercent: number]

// "di atas <previous> sampai dengan <upTo>" -> rate. The first band starts at 0; the last has no upper limit.
const TER_A: Band[] = [
  [5_400_000, 0],
  [5_650_000, 0.25],
  [5_950_000, 0.5],
  [6_300_000, 0.75],
  [6_750_000, 1],
  [7_500_000, 1.25],
  [8_550_000, 1.5],
  [9_650_000, 1.75],
  [10_050_000, 2],
  [10_350_000, 2.25],
  [10_700_000, 2.5],
  [11_050_000, 3],
  [11_600_000, 3.5],
  [12_500_000, 4],
  [13_750_000, 5],
  [15_100_000, 6],
  [16_950_000, 7],
  [19_750_000, 8],
  [24_150_000, 9],
  [26_450_000, 10],
  [28_000_000, 11],
  [30_050_000, 12],
  [32_400_000, 13],
  [35_400_000, 14],
  [39_100_000, 15],
  [43_850_000, 16],
  [47_800_000, 17],
  [51_400_000, 18],
  [56_300_000, 19],
  [62_200_000, 20],
  [68_600_000, 21],
  [77_500_000, 22],
  [89_000_000, 23],
  [103_000_000, 24],
  [125_000_000, 25],
  [157_000_000, 26],
  [206_000_000, 27],
  [337_000_000, 28],
  [454_000_000, 29],
  [550_000_000, 30],
  [695_000_000, 31],
  [910_000_000, 32],
  [1_400_000_000, 33],
  [Infinity, 34],
]

const TER_B: Band[] = [
  [6_200_000, 0],
  [6_500_000, 0.25],
  [6_850_000, 0.5],
  [7_300_000, 0.75],
  [9_200_000, 1],
  [10_750_000, 1.5],
  [11_250_000, 2],
  [11_600_000, 2.5],
  [12_600_000, 3],
  [13_600_000, 4],
  [14_950_000, 5],
  [16_400_000, 6],
  [18_450_000, 7],
  [21_850_000, 8],
  [26_000_000, 9],
  [27_700_000, 10],
  [29_350_000, 11],
  [31_450_000, 12],
  [33_950_000, 13],
  [37_100_000, 14],
  [41_100_000, 15],
  [45_800_000, 16],
  [49_500_000, 17],
  [53_800_000, 18],
  [58_500_000, 19],
  [64_000_000, 20],
  [71_000_000, 21],
  [80_000_000, 22],
  [93_000_000, 23],
  [109_000_000, 24],
  [129_000_000, 25],
  [163_000_000, 26],
  [211_000_000, 27],
  [374_000_000, 28],
  [459_000_000, 29],
  [555_000_000, 30],
  [704_000_000, 31],
  [957_000_000, 32],
  [1_405_000_000, 33],
  [Infinity, 34],
]

const TER_C: Band[] = [
  [6_600_000, 0],
  [6_950_000, 0.25],
  [7_350_000, 0.5],
  [7_800_000, 0.75],
  [8_850_000, 1],
  [9_800_000, 1.25],
  [10_950_000, 1.5],
  [11_200_000, 1.75],
  [12_050_000, 2],
  [12_950_000, 3],
  [14_150_000, 4],
  [15_550_000, 5],
  [17_050_000, 6],
  [19_500_000, 7],
  [22_700_000, 8],
  [26_600_000, 9],
  [28_100_000, 10],
  [30_100_000, 11],
  [32_600_000, 12],
  [35_400_000, 13],
  [38_900_000, 14],
  [43_000_000, 15],
  [47_400_000, 16],
  [51_200_000, 17],
  [55_800_000, 18],
  [60_400_000, 19],
  [66_700_000, 20],
  [74_500_000, 21],
  [83_200_000, 22],
  [95_600_000, 23],
  [110_000_000, 24],
  [134_000_000, 25],
  [169_000_000, 26],
  [221_000_000, 27],
  [390_000_000, 28],
  [463_000_000, 29],
  [561_000_000, 30],
  [709_000_000, 31],
  [965_000_000, 32],
  [1_419_000_000, 33],
  [Infinity, 34],
]

const TER: Record<TerCategory, Band[]> = { A: TER_A, B: TER_B, C: TER_C }

/** The TER rate (percent) that applies to a month's gross income. */
export function terRate(category: TerCategory, monthlyGross: number): number {
  for (const [upTo, rate] of TER[category]) if (monthlyGross <= upTo) return rate
  return TER[category][TER[category].length - 1][1]
}

/** PPh 21 withheld in a month other than the last: gross income of the month x the effective rate. */
export function monthlyTerTax(status: PtkpStatus, monthlyGross: number): { category: TerCategory; rate: number; tax: number } {
  const category = terCategory(status)
  const rate = terRate(category, monthlyGross)
  // the PMK 168/2023 example (21% x 65.605.059 = 13.777.062) is the same whether rounded or cut, so nearest is used
  return { category, rate, tax: monthlyGross > 0 ? Math.round(monthlyGross * rate / 100) : 0 }
}

/** UU PPh Pasal 17(1)(a) on a yearly taxable income (already rounded down to the thousand). */
export function progressiveTax(pkp: number): number {
  const layers: [number, number][] = [[60_000_000, 0.05], [250_000_000, 0.15], [500_000_000, 0.25], [5_000_000_000, 0.30], [Infinity, 0.35]]
  let tax = 0, from = 0
  for (const [to, rate] of layers) {
    if (pkp <= from) break
    tax += (Math.min(pkp, to) - from) * rate
    from = to
  }
  return Math.round(tax)
}

/** Biaya jabatan: 5% of gross, at most Rp500.000 for each month worked (Rp6.000.000 for a full year). */
export const jobCost = (gross: number, months: number) => Math.min(gross * 0.05, 500_000 * months)

export type FinalMonthInput = {
  status: PtkpStatus
  /** Gross income from the start of the year (or of employment) up to and including the last month. */
  grossYear: number
  /** Pension / old-age contributions the employee paid through the employer (JHT, JP, pension fund). */
  pensionYear: number
  /** Mandatory zakat or religious donations paid through the employer. */
  zakatYear: number
  /** Months worked in the year at this employer, up to and including the last month (1-12). */
  months: number
  /**
   * True when the net income is annualised and the tax prorated (PMK 168/2023 Pasal 15(3)): the person's
   * tax obligation as a resident began after January, or the employment ends before December. False when
   * the whole year counts (including someone resident since January who simply started working later).
   */
  annualise: boolean
  /** PPh 21 already withheld in the earlier months. */
  withheldBefore: number
}

export type FinalMonthResult = {
  jobCost: number; neto: number; netoAnnualised: number; ptkp: number
  pkp: number; taxYear: number; taxDue: number
  /** What to withhold in the last month; negative = over-withheld, to be refunded to the employee. */
  toWithhold: number
}

export function finalMonthTax(i: FinalMonthInput): FinalMonthResult {
  const bj = jobCost(i.grossYear, i.months)
  const neto = Math.max(0, i.grossYear - bj - i.pensionYear - i.zakatYear)
  const factor = i.annualise ? 12 / i.months : 1
  const netoAnnualised = neto * factor
  const ptkp = ptkpAmount(i.status)
  // taxable income is rounded down to whole thousands of rupiah (PMK 168/2023 Pasal 8(4))
  const pkp = Math.max(0, Math.floor((netoAnnualised - ptkp) / 1000) * 1000)
  const taxYear = progressiveTax(pkp)
  const taxDue = i.annualise ? Math.round(taxYear * i.months / 12) : taxYear
  return { jobCost: bj, neto, netoAnnualised, ptkp, pkp, taxYear, taxDue, toWithhold: taxDue - i.withheldBefore }
}
