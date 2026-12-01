// One employee's payroll line for one month: who is on the payroll, which method applies (TER, or the
// annual calculation in the last month), and the pay. Pure (no database); the rates live in ./pph21.
import { finalMonthTax, isPtkpStatus, monthlyTerTax, terCategory, type PtkpStatus } from './pph21'

export type Employee = {
  id: string
  name: string
  tin: string | null
  ptkp_status: string
  start_date: string
  end_date: string | null
  /** The person became a tax resident only when starting this job (e.g. arrived from abroad this year). */
  new_resident: boolean
}

/** What is paid for the month. Taxable gross = cash pay + the premiums the employer pays on the employee's behalf. */
export type PayInputs = {
  base_salary: number
  allowance: number
  overtime: number
  bonus: number
  /** JKK, JKM and health premiums paid by the employer: income of the employee (PMK 168/2023 Pasal 5(3)). */
  employer_insurance: number
  /** JHT / JP / pension contributions the employee pays; deductible in the annual calculation. */
  employee_pension: number
  /** Mandatory zakat paid through the employer; deductible in the annual calculation. */
  zakat: number
  /** Other deductions from pay (health contribution, loans …); no effect on the tax. */
  other_deduction: number
}

/** Amounts of the same year before this month: what was entered as opening balance plus earlier runs. */
export type Prior = { gross: number; pension: number; zakat: number; tax: number; coveredMonths: ReadonlySet<number> }

export type PayrollResult = {
  category: string
  method: 'TER' | 'LAST_MONTH'
  terRate: number | null
  gross: number
  cash: number
  pph21: number
  netPay: number
  detail: Record<string, number | boolean> | null
  warnings: string[]
}

export const NO_PRIOR: Prior = { gross: 0, pension: 0, zakat: 0, tax: 0, coveredMonths: new Set() }

export const isMasa = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m)
const monthOf = (masa: string) => Number(masa.slice(5, 7))
const lastDay = (masa: string) => { const [y, m] = masa.split('-').map(Number); return `${masa}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` }

/** On the payroll in this month: started on or before its last day, and not left before its first day. */
export function isActiveIn(e: Pick<Employee, 'start_date' | 'end_date'>, masa: string): boolean {
  return e.start_date <= lastDay(masa) && (!e.end_date || e.end_date >= `${masa}-01`)
}

/** First month of the year in which the employee is paid by this employer (1 if employed since before the year). */
export function firstMonthIn(e: Pick<Employee, 'start_date'>, year: number): number {
  return e.start_date.slice(0, 4) === String(year) ? monthOf(e.start_date.slice(0, 7)) : 1
}

/** The last month is December, or the month the employment ends. */
export function isLastMonth(e: Pick<Employee, 'end_date'>, masa: string): boolean {
  return monthOf(masa) === 12 || (!!e.end_date && e.end_date.slice(0, 7) === masa)
}

export const grossOf = (i: PayInputs) => i.base_salary + i.allowance + i.overtime + i.bonus + i.employer_insurance
export const cashOf = (i: PayInputs) => i.base_salary + i.allowance + i.overtime + i.bonus

export function computeLine(e: Employee, masa: string, input: PayInputs, prior: Prior = NO_PRIOR): PayrollResult {
  if (!isPtkpStatus(e.ptkp_status)) throw new Error(`Status PTKP ${e.name} tidak dikenal: ${e.ptkp_status}`)
  const status: PtkpStatus = e.ptkp_status
  const warnings: string[] = []
  const gross = grossOf(input)
  const cash = cashOf(input)
  const year = Number(masa.slice(0, 4))
  const month = monthOf(masa)

  if (!/^\d{15,16}$/.test((e.tin ?? '').replace(/\D/g, ''))) warnings.push('NPWP/NIK belum diisi atau tidak 15/16 digit')

  let pph21: number
  let method: PayrollResult['method']
  let terRate: number | null = null
  let detail: PayrollResult['detail'] = null

  if (isLastMonth(e, masa)) {
    method = 'LAST_MONTH'
    const first = firstMonthIn(e, year)
    const months = month - first + 1
    const missing: number[] = []
    for (let m = first; m < month; m++) if (!prior.coveredMonths.has(m)) missing.push(m)
    if (missing.length) warnings.push(`Data bulan ${missing.join(', ')} belum ada (penggajian atau saldo awal); perhitungan akhir tahun bisa keliru`)
    const annualise = e.new_resident || month < 12
    const r = finalMonthTax({
      status, months, annualise,
      grossYear: prior.gross + gross, pensionYear: prior.pension + input.employee_pension, zakatYear: prior.zakat + input.zakat,
      withheldBefore: prior.tax,
    })
    pph21 = r.toWithhold
    detail = { months, annualise, grossYear: prior.gross + gross, jobCost: r.jobCost, neto: r.neto, netoAnnualised: r.netoAnnualised, ptkp: r.ptkp, pkp: r.pkp, taxYear: r.taxYear, taxDue: r.taxDue, withheldBefore: prior.tax }
    if (pph21 < 0) warnings.push('PPh 21 kelebihan potong: dikembalikan ke karyawan bersama gaji bulan ini')
  } else {
    method = 'TER'
    const t = monthlyTerTax(status, gross)
    pph21 = t.tax
    terRate = t.rate
  }

  const netPay = cash - input.employee_pension - input.zakat - input.other_deduction - pph21
  if (netPay < 0) warnings.push('Gaji bersih negatif: potongan lebih besar dari gaji')
  return { category: terCategory(status), method, terRate, gross, cash, pph21, netPay, detail, warnings }
}
