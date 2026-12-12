import { describe, expect, it } from 'vitest'
import { depreciationGap } from './disposalHint'

const asset = (over: Partial<Parameters<typeof depreciationGap>[0]> = {}) => ({
  acquisition_date: '2026-01-15', fullyDepreciated: false, lastDepreciation: { year: 2026, month: 5 }, ...over,
})

describe('depreciationGap', () => {
  it('is fine when depreciation is booked up to the month before the disposal month', () => {
    expect(depreciationGap(asset(), '2026-06-20')).toBeNull()
  })

  it('names the last booked month and the month that should be booked when depreciation is behind', () => {
    expect(depreciationGap(asset(), '2026-09-10')).toEqual({ need: { year: 2026, month: 8 }, last: { year: 2026, month: 5 } })
  })

  it('wraps over a year end: a January disposal needs December of the year before', () => {
    expect(depreciationGap(asset({ lastDepreciation: { year: 2026, month: 10 } }), '2027-01-05')).toEqual({ need: { year: 2026, month: 12 }, last: { year: 2026, month: 10 } })
  })

  it('an asset with no depreciation booked at all is behind once a month has passed since acquisition', () => {
    expect(depreciationGap(asset({ lastDepreciation: null }), '2026-04-01')).toEqual({ need: { year: 2026, month: 3 }, last: null })
  })

  it('disposing in the acquisition month (or before any month has passed) needs nothing', () => {
    expect(depreciationGap(asset({ lastDepreciation: null }), '2026-01-31')).toBeNull()
  })

  it('a fully depreciated asset needs nothing, and neither does a date that is not complete yet', () => {
    expect(depreciationGap(asset({ fullyDepreciated: true, lastDepreciation: null }), '2030-01-01')).toBeNull()
    expect(depreciationGap(asset(), '2026-0')).toBeNull()
    expect(depreciationGap(asset(), '')).toBeNull()
  })
})
