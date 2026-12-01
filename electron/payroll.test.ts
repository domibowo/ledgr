import { describe, expect, it } from 'vitest'
import { computeLine, firstMonthIn, isActiveIn, isLastMonth, type Employee, type PayInputs, type Prior } from './payroll'

const emp = (o: Partial<Employee> = {}): Employee => ({ id: 'e1', name: 'Tuan R', tin: '3171234567890001', ptkp_status: 'K/0', start_date: '2020-03-01', end_date: null, new_resident: false, ...o })
const pay = (o: Partial<PayInputs> = {}): PayInputs => ({ base_salary: 10_000_000, allowance: 0, overtime: 0, bonus: 0, employer_insurance: 0, employee_pension: 100_000, zakat: 0, other_deduction: 0, ...o })
const prior = (o: Partial<Prior> = {}, months: number[] = []): Prior => ({ gross: 0, pension: 0, zakat: 0, tax: 0, coveredMonths: new Set(months), ...o })

describe('who is paid when', () => {
  it('active from the start date to the end date, month by month', () => {
    const e = emp({ start_date: '2026-09-15', end_date: '2026-11-10' })
    expect(isActiveIn(e, '2026-08')).toBe(false)
    expect(isActiveIn(e, '2026-09')).toBe(true)
    expect(isActiveIn(e, '2026-11')).toBe(true)
    expect(isActiveIn(e, '2026-12')).toBe(false)
  })
  it('the last month is December or the month the job ends', () => {
    expect(isLastMonth(emp(), '2026-12')).toBe(true)
    expect(isLastMonth(emp(), '2026-11')).toBe(false)
    expect(isLastMonth(emp({ end_date: '2026-08-31' }), '2026-08')).toBe(true)
  })
  it('first month in the year', () => {
    expect(firstMonthIn(emp({ start_date: '2026-09-01' }), 2026)).toBe(9)
    expect(firstMonthIn(emp({ start_date: '2020-09-01' }), 2026)).toBe(1)
  })
})

describe('computeLine', () => {
  it('a normal month uses TER on the whole taxable gross, employer premiums included', () => {
    const r = computeLine(emp(), '2026-05', pay({ allowance: 2_000_000, employer_insurance: 80_000 }))
    expect(r.method).toBe('TER')
    expect(r.gross).toBe(12_080_000)
    expect(r.terRate).toBe(4) // K/0 -> category A, 11,6 jt..12,5 jt
    expect(r.pph21).toBe(483_200)
    expect(r.cash).toBe(12_000_000)
    expect(r.netPay).toBe(12_000_000 - 100_000 - 483_200)
  })
  it('PMK 168/2023 Tuan R: December = Rp515.000 with eleven months at 2%', () => {
    const r = computeLine(emp(), '2026-12', pay(), prior({ gross: 110_000_000, pension: 1_100_000, tax: 2_200_000 }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]))
    expect(r.method).toBe('LAST_MONTH')
    expect(r.pph21).toBe(515_000)
    expect(r.warnings).toEqual([])
    expect(r.detail).toMatchObject({ months: 12, annualise: false, pkp: 54_300_000, taxYear: 2_715_000 })
  })
  it('PMK 168/2023 Tuan D leaving in August is annualised and prorated: Rp1.200.000', () => {
    const e = emp({ ptkp_status: 'TK/0', start_date: '2020-01-01', end_date: '2026-08-31' })
    const r = computeLine(e, '2026-08', pay({ base_salary: 17_500_000, employee_pension: 0 }), prior({ gross: 122_500_000, tax: 9_800_000 }, [1, 2, 3, 4, 5, 6, 7]))
    expect(r.method).toBe('LAST_MONTH')
    expect(r.pph21).toBe(1_200_000)
    expect(r.detail).toMatchObject({ months: 8, annualise: true, taxYear: 16_500_000, taxDue: 11_000_000 })
  })
  it('PMK 168/2023 Tuan B: resident all year but starting in September is not annualised, refund Rp2.975.000', () => {
    const e = emp({ ptkp_status: 'TK/0', start_date: '2026-09-01' })
    const r = computeLine(e, '2026-12', pay({ base_salary: 15_500_000 }), prior({ gross: 46_500_000, pension: 300_000, tax: 3_255_000 }, [9, 10, 11]))
    expect(r.pph21).toBe(-2_975_000)
    expect(r.warnings.some(w => /kelebihan potong/.test(w))).toBe(true)
    expect(r.netPay).toBe(15_500_000 - 100_000 + 2_975_000)
  })
  it('PMK 168/2023 Tuan C: a new resident is annualised, Rp580.000', () => {
    const e = emp({ ptkp_status: 'TK/0', start_date: '2026-09-01', new_resident: true })
    const r = computeLine(e, '2026-12', pay({ base_salary: 15_500_000, employee_pension: 0, zakat: 775_000 }), prior({ gross: 46_500_000, zakat: 2_325_000, tax: 3_255_000 }, [9, 10, 11]))
    expect(r.pph21).toBe(580_000)
  })
  it('warns when an earlier month has no data, and when the NPWP/NIK is missing or the pay goes negative', () => {
    const r = computeLine(emp({ tin: '123' }), '2026-12', pay(), prior({}, [1, 2, 3]))
    expect(r.warnings.some(w => /NPWP\/NIK/.test(w))).toBe(true)
    expect(r.warnings.some(w => /bulan 4, 5, 6, 7, 8, 9, 10, 11/.test(w))).toBe(true)
    const neg = computeLine(emp(), '2026-05', pay({ base_salary: 1_000_000, other_deduction: 2_000_000 }))
    expect(neg.warnings.some(w => /negatif/.test(w))).toBe(true)
  })
  it('refuses an unknown PTKP status', () => {
    expect(() => computeLine(emp({ ptkp_status: 'K/9' }), '2026-05', pay())).toThrow(/tidak dikenal/)
  })
})
