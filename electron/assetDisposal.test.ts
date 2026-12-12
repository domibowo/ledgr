import { describe, expect, it } from 'vitest'
import { computeDisposal } from './assetDisposal'

const sum = (ls: { type: string; amount: number }[], t: string) => Math.round(ls.filter(l => l.type === t).reduce((s, l) => s + l.amount, 0) * 100) / 100
const roles = (d: ReturnType<typeof computeDisposal>) => d.lines.map(l => l.role)

describe('computeDisposal', () => {
  it('a sale above book value books a gain: cash and accumulated depreciation in, asset and gain out', () => {
    const d = computeDisposal({ cost: 10_000_000, accumulated: 6_000_000, proceeds: 5_000_000 })
    expect(d.bookValue).toBe(4_000_000)
    expect(d.gainLoss).toBe(1_000_000)
    expect(d.lines).toEqual([
      { role: 'PROCEEDS', type: 'DEBIT', amount: 5_000_000 },
      { role: 'ACCUM', type: 'DEBIT', amount: 6_000_000 },
      { role: 'ASSET', type: 'CREDIT', amount: 10_000_000 },
      { role: 'GAIN_LOSS', type: 'CREDIT', amount: 1_000_000 },
    ])
  })

  it('a sale below book value books a loss as a debit', () => {
    const d = computeDisposal({ cost: 10_000_000, accumulated: 6_000_000, proceeds: 1_500_000 })
    expect(d.gainLoss).toBe(-2_500_000)
    expect(d.lines.find(l => l.role === 'GAIN_LOSS')).toEqual({ role: 'GAIN_LOSS', type: 'DEBIT', amount: 2_500_000 })
  })

  it('a sale exactly at book value has no gain/loss line', () => {
    const d = computeDisposal({ cost: 10_000_000, accumulated: 6_000_000, proceeds: 4_000_000 })
    expect(d.gainLoss).toBe(0)
    expect(roles(d)).toEqual(['PROCEEDS', 'ACCUM', 'ASSET'])
  })

  it('scrapping a part-depreciated asset for nothing writes the book value off as a loss, with no proceeds line', () => {
    const d = computeDisposal({ cost: 10_000_000, accumulated: 6_000_000, proceeds: 0 })
    expect(d.gainLoss).toBe(-4_000_000)
    expect(roles(d)).toEqual(['ACCUM', 'ASSET', 'GAIN_LOSS'])
  })

  it('a fully depreciated asset scrapped for nothing only removes cost and accumulated depreciation', () => {
    const d = computeDisposal({ cost: 5_000_000, accumulated: 5_000_000, proceeds: 0 })
    expect(d.bookValue).toBe(0)
    expect(roles(d)).toEqual(['ACCUM', 'ASSET'])
  })

  it('an asset with no depreciation yet leaves out the accumulated line', () => {
    const d = computeDisposal({ cost: 2_000_000, accumulated: 0, proceeds: 2_500_000 })
    expect(roles(d)).toEqual(['PROCEEDS', 'ASSET', 'GAIN_LOSS'])
    expect(d.gainLoss).toBe(500_000)
  })

  it('works in whole cents: a depreciation total with a long fraction is rounded, and the entry still balances exactly', () => {
    const d = computeDisposal({ cost: 10_000_000, accumulated: 3_333_333.333333333, proceeds: 7_000_000 })
    expect(d.accumulated).toBe(3_333_333.33)
    expect(d.bookValue).toBe(6_666_666.67)
    expect(d.gainLoss).toBe(333_333.33)
    expect(sum(d.lines, 'DEBIT')).toBe(sum(d.lines, 'CREDIT'))
  })

  it('always balances, over many combinations', () => {
    for (const cost of [1, 99.99, 1_000_000, 12_345_678.91]) {
      for (const share of [0, 0.1, 1 / 3, 0.5, 0.999, 1]) {
        for (const proceeds of [0, 0.01, cost * 0.4, cost, cost * 1.7]) {
          const d = computeDisposal({ cost, accumulated: cost * share, proceeds })
          expect(sum(d.lines, 'DEBIT'), `${cost}/${share}/${proceeds}`).toBe(sum(d.lines, 'CREDIT'))
        }
      }
    }
  })

  it('refuses amounts that make no sense', () => {
    expect(() => computeDisposal({ cost: 1000, accumulated: 1500, proceeds: 0 })).toThrow(/akumulasi/i)
    expect(() => computeDisposal({ cost: 1000, accumulated: 0, proceeds: -1 })).toThrow(/hasil/i)
    expect(() => computeDisposal({ cost: 1000, accumulated: 0, proceeds: Number.NaN })).toThrow(/hasil/i)
  })
})
