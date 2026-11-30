import { describe, expect, it } from 'vitest'
import { computeCorporateTax, creditableOffset, facilityShare } from './corporateTax'

const BN = 1_000_000_000

describe('facilityShare (Pasal 31E)', () => {
  it('is 100% up to Rp4,8 miliar, proportional up to Rp50 miliar, and 0 above', () => {
    expect(facilityShare(0)).toBe(1)
    expect(facilityShare(4.8 * BN)).toBe(1)
    expect(facilityShare(9.6 * BN)).toBeCloseTo(0.5, 10)
    expect(facilityShare(50 * BN)).toBeCloseTo(0.096, 10)
    expect(facilityShare(50 * BN + 1)).toBe(0)
  })
})

describe('computeCorporateTax', () => {
  it('31E: whole profit at 11% when turnover is within Rp4,8 miliar', () => {
    const r = computeCorporateTax('NORMAL_11', { periodTurnover: 2 * BN, annualTurnover: 2 * BN, pretax: 400_000_000 })
    expect(r.amount).toBe(44_000_000)
    expect(r.notes).toEqual([])
    expect(r.creditable).toBe(true)
  })

  it('31E: only part of the profit gets 11% between Rp4,8 and Rp50 miliar (DJP worked example shape)', () => {
    // turnover 50 bn, taxable income 5 bn → facility part = 4.8/50 × 5 bn = 480 juta at 11%, rest at 22%
    const r = computeCorporateTax('NORMAL_11', { periodTurnover: 50 * BN, annualTurnover: 50 * BN, pretax: 5 * BN })
    expect(r.amount).toBe(Math.round(480_000_000 * 0.11 + 4_520_000_000 * 0.22))
    expect(r.notes).toHaveLength(1)
    expect(r.notes[0]).toContain('9,6%')
  })

  it('31E: falls back to 22% above Rp50 miliar and says so', () => {
    const r = computeCorporateTax('NORMAL_11', { periodTurnover: 60 * BN, annualTurnover: 60 * BN, pretax: 1_000_000_000 })
    expect(r.amount).toBe(220_000_000)
    expect(r.notes[0]).toContain('Rp50 miliar')
  })

  it('uses annual turnover for the ratio but the period profit for the base', () => {
    // a single month of a year whose turnover so far is 9,6 bn: half the profit gets 11%
    const r = computeCorporateTax('NORMAL_11', { periodTurnover: 1 * BN, annualTurnover: 9.6 * BN, pretax: 100_000_000 })
    expect(r.amount).toBe(Math.round(100_000_000 * (0.5 * 0.11 + 0.5 * 0.22)))
  })

  it('no tax on a loss', () => {
    expect(computeCorporateTax('NORMAL_11', { periodTurnover: BN, annualTurnover: BN, pretax: -5 }).amount).toBe(0)
    expect(computeCorporateTax('NORMAL_22', { periodTurnover: BN, annualTurnover: BN, pretax: 0 }).amount).toBe(0)
  })

  it('NORMAL_22 is flat 22% and flags when the 31E facility would have applied', () => {
    const small = computeCorporateTax('NORMAL_22', { periodTurnover: 3 * BN, annualTurnover: 3 * BN, pretax: 100_000_000 })
    expect(small.amount).toBe(22_000_000)
    expect(small.notes).toHaveLength(1)
    const big = computeCorporateTax('NORMAL_22', { periodTurnover: 80 * BN, annualTurnover: 80 * BN, pretax: 100_000_000 })
    expect(big.notes).toEqual([])
  })

  it('final UMKM is 0,5% of period turnover, even in a loss, and is not creditable', () => {
    const r = computeCorporateTax('UMKM_FINAL_0_5', { periodTurnover: 1_000_000_000, annualTurnover: 1_000_000_000, pretax: -10 })
    expect(r.amount).toBe(5_000_000)
    expect(r.creditable).toBe(false)
  })

  it('unset or NONE scheme produces no estimate', () => {
    for (const s of [null, undefined, 'NONE']) {
      const r = computeCorporateTax(s, { periodTurnover: BN, annualTurnover: BN, pretax: BN })
      expect(r).toEqual({ amount: 0, label: null, notes: [], creditable: false })
    }
  })
})

describe('creditableOffset', () => {
  it('is capped by the tax, the year credits and the prepaid balance', () => {
    expect(creditableOffset(100, 40, 500)).toBe(40)
    expect(creditableOffset(100, 400, 500)).toBe(100)
    expect(creditableOffset(100, 400, 30)).toBe(30)
  })
  it('is zero when there is nothing to net', () => {
    expect(creditableOffset(0, 40, 40)).toBe(0)
    expect(creditableOffset(100, 0, 40)).toBe(0)
    expect(creditableOffset(100, -5, 40)).toBe(0)
    expect(creditableOffset(100, 40, 0)).toBe(0)
  })
})
