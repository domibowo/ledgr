export const PTKP_STATUSES = ['TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3'] as const
export type PtkpStatus = (typeof PTKP_STATUSES)[number]

export type EmployeeOpening = { employee_id: string; year: number; through_month: number; gross: number; pension: number; zakat: number; tax: number }

export type Employee = {
  id: string; company_id: string; name: string; tin: string | null; ptkp_status: PtkpStatus
  start_date: string; end_date: string | null; new_resident: number
  foreign_national: number; passport: string | null; position: string | null
  base_salary: number; fixed_allowance: number; employer_insurance: number; employee_pension: number; zakat: number; other_deduction: number
  is_active: number; note: string | null; opening: EmployeeOpening[]
}

export type EmployeeInput = Omit<Employee, 'company_id' | 'id' | 'opening' | 'is_active'> & {
  id?: string; company_id: string; is_active?: number
  opening?: { year: number; through_month: number; gross: number; pension: number; zakat: number; tax: number } | null
}

export type PayrollSettings = { expense_account_id: string | null; pph21_account_id: string | null; deduction_account_id: string | null; pay_account_id: string | null }

export type PayrollRunSummary = {
  id: string; masa: string; pay_date: string; status: 'DRAFT' | 'POSTED'; entry_id: string | null; entry_number: string | null; posted_at: string | null
  count: number; gross: number; pph21: number; net: number
}

export type PayInputs = {
  base_salary: number; allowance: number; overtime: number; bonus: number; employer_insurance: number
  employee_pension: number; zakat: number; other_deduction: number
}

export type PayrollLine = PayInputs & {
  employee_id: string; employee_name: string; tin: string | null; ptkp_status: string
  category: string; method: 'TER' | 'LAST_MONTH'; terRate: number | null; gross: number; cash: number; pph21: number; netPay: number
  detail: Record<string, number | boolean> | null; warnings: string[]
}

export type PayrollComputation = {
  masa: string; lines: PayrollLine[]
  totals: { count: number; gross: number; pph21: number; net: number; deductions: number }
  existing: { id: string; status: 'DRAFT' | 'POSTED' } | null
}

export type SavedPayrollRun = PayrollRunSummary & {
  lines: (PayInputs & {
    id: string; employee_id: string; employee_name: string; tin: string | null; ptkp_status: string; category: string
    gross: number; method: 'TER' | 'LAST_MONTH'; ter_rate: number | null; pph21: number; net_pay: number
    proof_number: string | null; proof_date: string | null
    detail: (Record<string, number | boolean | string[]> & { warnings?: string[] }) | null
  })[]
}

export type DepositStatus = 'NOTHING_DUE' | 'PAID_ON_TIME' | 'PAID_LATE' | 'OPEN' | 'OVERDUE'

export type SptMasaReport = {
  masa: string; runStatus: 'DRAFT' | 'POSTED' | null; payDate: string | null; dueDeposit: string; dueReport: string; employees: number
  slips: { bpmp: { count: number; gross: number; tax: number; issued: number }; a1: { count: number; gross: number; tax: number; issued: number } }
  gross: number; tax: number; refunds: number
  ledger: { configured: boolean; postedTax: number; difference: number; otherCredits: number }
  payment: { status: DepositStatus; paid: number; outstanding: number; lastPaymentDate: string | null; deposits: { date: string; entryNumber: string | null; amount: number; applied: number }[]; unallocatedCredit: number }
  lines: { name: string; ptkp: string; method: 'TER' | 'LAST_MONTH'; gross: number; tax: number; proofNumber: string | null }[]
  notes: string[]
}
