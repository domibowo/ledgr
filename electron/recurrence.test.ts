import { describe, expect, it } from 'vitest'
import {
  describeSchedule, firstOccurrenceOnOrAfter, isValidSchedule, occurrenceAt, occurrencesUpTo, pendingOccurrences,
  type Schedule,
} from './recurrence'

const S = (o: Partial<Schedule>): Schedule => ({ frequency: 'MONTHLY', interval: 1, startDate: '2025-01-15', endDate: null, ...o })

describe('occurrenceAt', () => {
  it('monthly keeps the day of month', () => {
    expect([0, 1, 2, 11, 12].map(k => occurrenceAt(S({}), k))).toEqual(['2025-01-15', '2025-02-15', '2025-03-15', '2025-12-15', '2026-01-15'])
  })

  it('month-end start is clamped per month but stays anchored to the 31st', () => {
    const s = S({ startDate: '2025-01-31' })
    expect([0, 1, 2, 3, 4, 5].map(k => occurrenceAt(s, k))).toEqual(['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30', '2025-05-31', '2025-06-30'])
  })

  it('handles leap years: 29 Feb and 31 Jan', () => {
    expect(occurrenceAt(S({ startDate: '2024-01-31' }), 1)).toBe('2024-02-29')
    expect(occurrenceAt(S({ startDate: '2024-02-29', frequency: 'YEARLY' }), 1)).toBe('2025-02-28')
    expect(occurrenceAt(S({ startDate: '2024-02-29', frequency: 'YEARLY' }), 4)).toBe('2028-02-29')
  })

  it('every N months and quarters', () => {
    expect([0, 1, 2].map(k => occurrenceAt(S({ interval: 2 }), k))).toEqual(['2025-01-15', '2025-03-15', '2025-05-15'])
    expect([0, 1, 2, 3].map(k => occurrenceAt(S({ frequency: 'QUARTERLY' }), k))).toEqual(['2025-01-15', '2025-04-15', '2025-07-15', '2025-10-15'])
  })

  it('weekly crosses month and year boundaries', () => {
    const s = S({ frequency: 'WEEKLY', startDate: '2024-12-25' })
    expect([0, 1, 2, 3].map(k => occurrenceAt(s, k))).toEqual(['2024-12-25', '2025-01-01', '2025-01-08', '2025-01-15'])
    expect(occurrenceAt(S({ frequency: 'WEEKLY', interval: 2, startDate: '2025-01-01' }), 2)).toBe('2025-01-29')
  })

  it('yearly', () => {
    expect([0, 1, 3].map(k => occurrenceAt(S({ frequency: 'YEARLY', startDate: '2025-03-10' }), k))).toEqual(['2025-03-10', '2026-03-10', '2028-03-10'])
  })

  it('wraps the year correctly for a December start', () => {
    expect([0, 1, 2].map(k => occurrenceAt(S({ startDate: '2025-12-20' }), k))).toEqual(['2025-12-20', '2026-01-20', '2026-02-20'])
  })
})

describe('occurrencesUpTo', () => {
  it('includes the start date and the boundary itself', () => {
    expect(occurrencesUpTo(S({}), '2025-03-15')).toEqual(['2025-01-15', '2025-02-15', '2025-03-15'])
    expect(occurrencesUpTo(S({}), '2025-03-14')).toEqual(['2025-01-15', '2025-02-15'])
  })
  it('nothing before the start date', () => {
    expect(occurrencesUpTo(S({}), '2025-01-14')).toEqual([])
  })
  it('stops at the end date (inclusive)', () => {
    expect(occurrencesUpTo(S({ endDate: '2025-03-15' }), '2025-12-31')).toEqual(['2025-01-15', '2025-02-15', '2025-03-15'])
    expect(occurrencesUpTo(S({ endDate: '2025-03-14' }), '2025-12-31')).toEqual(['2025-01-15', '2025-02-15'])
  })
  it('is capped so a weekly template started decades ago cannot run away', () => {
    expect(occurrencesUpTo(S({ frequency: 'WEEKLY', startDate: '1990-01-01' }), '2026-01-01', 50)).toHaveLength(50)
  })
})

describe('firstOccurrenceOnOrAfter', () => {
  it('finds the next date, or today itself when it is one', () => {
    expect(firstOccurrenceOnOrAfter(S({}), '2025-02-16')).toBe('2025-03-15')
    expect(firstOccurrenceOnOrAfter(S({}), '2025-02-15')).toBe('2025-02-15')
    expect(firstOccurrenceOnOrAfter(S({}), '2024-01-01')).toBe('2025-01-15')
  })
  it('null once the schedule has ended', () => {
    expect(firstOccurrenceOnOrAfter(S({ endDate: '2025-03-15' }), '2025-03-16')).toBeNull()
    expect(firstOccurrenceOnOrAfter(S({ endDate: '2025-03-15' }), '2025-03-15')).toBe('2025-03-15')
  })
})

describe('pendingOccurrences', () => {
  it('everything due and not yet handled — including missed months (catch-up)', () => {
    expect(pendingOccurrences(S({}), new Set(), '2025-04-20')).toEqual(['2025-01-15', '2025-02-15', '2025-03-15', '2025-04-15'])
  })
  it('skips handled dates, even when they are in the middle', () => {
    expect(pendingOccurrences(S({}), new Set(['2025-01-15', '2025-03-15']), '2025-04-20')).toEqual(['2025-02-15', '2025-04-15'])
  })
  it('nothing in the future', () => {
    expect(pendingOccurrences(S({}), new Set(['2025-01-15']), '2025-02-14')).toEqual([])
  })
})

describe('isValidSchedule', () => {
  it('accepts sane schedules', () => {
    expect(isValidSchedule(S({}))).toBe(true)
    expect(isValidSchedule(S({ endDate: '2025-01-15' }))).toBe(true)
  })
  it.each([
    [{ interval: 0 }], [{ interval: 61 }], [{ interval: 1.5 }], [{ frequency: 'DAILY' as never }],
    [{ startDate: '15/01/2025' }], [{ startDate: '1980-01-01' }], [{ endDate: '2024-12-31' }], [{ endDate: 'abc' }],
  ])('rejects %j', o => expect(isValidSchedule(S(o))).toBe(false))
})

describe('describeSchedule', () => {
  it('reads naturally in both languages', () => {
    expect(describeSchedule(S({}))).toEqual({ id: 'Setiap bulan tanggal 15', en: 'Every month on day 15' })
    expect(describeSchedule(S({ interval: 3 })).id).toBe('Setiap 3 bulan tanggal 15')
    expect(describeSchedule(S({ frequency: 'WEEKLY' })).en).toBe('Every week')
    expect(describeSchedule(S({ frequency: 'QUARTERLY' })).id).toBe('Setiap kuartal tanggal 15')
    expect(describeSchedule(S({ frequency: 'YEARLY' })).en).toBe('Every year (1/15)')
  })
})
