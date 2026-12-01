import { describe, expect, it } from 'vitest'
import { addMonths, allocateDeposits, depositStatus, dueDates } from './sptMasa'

describe('deadlines', () => {
  it('deposit on the 10th and the return on the 20th of the following month, across a year end', () => {
    expect(dueDates('2026-03')).toEqual({ deposit: '2026-04-10', report: '2026-04-20' })
    expect(dueDates('2026-12')).toEqual({ deposit: '2027-01-10', report: '2027-01-20' })
    expect(addMonths('2026-11', 3)).toBe('2027-02')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
  })
})

describe('allocateDeposits', () => {
  const dep = (id: string, date: string, amount: number) => ({ id, date, amount })

  it('settles the oldest month first and records the date that completed it', () => {
    const r = allocateDeposits([{ masa: '2026-02', amount: 200 }, { masa: '2026-01', amount: 100 }], [dep('a', '2026-02-10', 100), dep('b', '2026-03-10', 200)])
    expect(r.settlements.map(s => [s.masa, s.paid, s.outstanding, s.lastPaymentDate])).toEqual([['2026-01', 100, 0, '2026-02-10'], ['2026-02', 200, 0, '2026-03-10']])
    expect(r.credit).toBe(0)
  })
  it('one deposit can cover two months, and a short deposit leaves the rest outstanding', () => {
    const r = allocateDeposits([{ masa: '2026-01', amount: 100 }, { masa: '2026-02', amount: 100 }], [dep('a', '2026-02-10', 150)])
    expect(r.settlements[0]).toMatchObject({ paid: 100, outstanding: 0 })
    expect(r.settlements[1]).toMatchObject({ paid: 50, outstanding: 50, lastPaymentDate: '2026-02-10' })
  })
  it('an unneeded deposit stays as credit; deposits are used in date order, not list order', () => {
    const r = allocateDeposits([{ masa: '2026-01', amount: 100 }], [dep('late', '2026-03-01', 500), dep('early', '2026-02-10', 100)])
    expect(r.settlements[0].lastPaymentDate).toBe('2026-02-10')
    expect(r.credit).toBe(500)
  })
  it('ignores zero or negative deposits and tolerates cents', () => {
    const r = allocateDeposits([{ masa: '2026-01', amount: 0.3 }], [dep('a', '2026-02-01', -5), dep('b', '2026-02-02', 0.1), dep('c', '2026-02-03', 0.2)])
    expect(r.settlements[0].outstanding).toBe(0)
  })
})

describe('depositStatus', () => {
  const s = (o: Partial<{ due: number; outstanding: number; lastPaymentDate: string | null }>) => ({ due: 100, outstanding: 0, lastPaymentDate: '2026-04-09', ...o })
  it('on time up to and including the 10th, late after it', () => {
    expect(depositStatus(s({ lastPaymentDate: '2026-04-10' }), '2026-03', '2026-06-01')).toBe('PAID_ON_TIME')
    expect(depositStatus(s({ lastPaymentDate: '2026-04-11' }), '2026-03', '2026-06-01')).toBe('PAID_LATE')
  })
  it('unpaid is open until the due date and overdue after it', () => {
    expect(depositStatus(s({ outstanding: 100, lastPaymentDate: null }), '2026-03', '2026-04-10')).toBe('OPEN')
    expect(depositStatus(s({ outstanding: 100, lastPaymentDate: null }), '2026-03', '2026-04-11')).toBe('OVERDUE')
  })
  it('nothing to deposit when the month has no tax', () => {
    expect(depositStatus(s({ due: 0, outstanding: 0, lastPaymentDate: null }), '2026-03', '2026-06-01')).toBe('NOTHING_DUE')
  })
})
