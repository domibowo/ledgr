import { describe, expect, it } from 'vitest'
import { applyMovement, averageCost, round2, round4, type StockState } from './inventoryCosting'

const empty: StockState = { quantity: 0, value: 0 }

describe('applyMovement (weighted average)', () => {
  it('two purchases then a sale are costed at the running average', () => {
    const a = applyMovement(empty, { kind: 'IN', quantity: 10, unitCost: 1000 })
    expect(a.totalCost).toBe(10_000)
    const b = applyMovement(a.after, { kind: 'IN', quantity: 10, unitCost: 1200 })
    expect(b.after).toEqual({ quantity: 20, value: 22_000 })
    expect(averageCost(b.after)).toBe(1100)

    const c = applyMovement(b.after, { kind: 'OUT', quantity: 5 })
    expect(c.totalCost).toBe(5500)
    expect(c.unitCost).toBe(1100)
    expect(c.after).toEqual({ quantity: 15, value: 16_500 })

    const d = applyMovement(c.after, { kind: 'OUT', quantity: 15 })
    expect(d.totalCost).toBe(16_500)
    expect(d.after).toEqual({ quantity: 0, value: 0 })
  })

  it('selling everything clears the value to exactly zero even when cents do not divide evenly', () => {
    const a = applyMovement(empty, { kind: 'IN', quantity: 3, unitCost: 333.33 })
    expect(a.totalCost).toBe(999.99)
    const b = applyMovement(a.after, { kind: 'OUT', quantity: 1 })
    expect(b.totalCost).toBe(333.33)
    const c = applyMovement(b.after, { kind: 'OUT', quantity: 2 })
    expect(c.totalCost).toBe(666.66)
    expect(c.after).toEqual({ quantity: 0, value: 0 })
  })

  it('fractional quantities add up exactly (0.1 + 0.2 = 0.3)', () => {
    const a = applyMovement(empty, { kind: 'IN', quantity: 0.1, unitCost: 100 })
    const b = applyMovement(a.after, { kind: 'IN', quantity: 0.2, unitCost: 100 })
    expect(b.after.quantity).toBe(0.3)
    expect(round4(0.1 + 0.2)).toBe(0.3)
  })

  it('found stock is valued at the current average; with nothing on hand it needs a unit cost', () => {
    const on: StockState = { quantity: 15, value: 16_500 }
    expect(applyMovement(on, { kind: 'ADJUST_IN', quantity: 3 }).totalCost).toBe(3300)
    expect(() => applyMovement(empty, { kind: 'ADJUST_IN', quantity: 3 })).toThrow(/biaya/i)
    const r = applyMovement(empty, { kind: 'ADJUST_IN', quantity: 3, unitCost: 50 })
    expect(r.totalCost).toBe(round2(3 * 50))
    expect(r.after).toEqual({ quantity: 3, value: 150 })
  })

  it('lost stock is costed like a sale', () => {
    const on: StockState = { quantity: 15, value: 16_500 }
    const r = applyMovement(on, { kind: 'ADJUST_OUT', quantity: 1 })
    expect(r.totalCost).toBe(1100)
    expect(r.after).toEqual({ quantity: 14, value: 15_400 })
  })

  it('refuses to take more than is on hand', () => {
    expect(() => applyMovement({ quantity: 15, value: 16_500 }, { kind: 'OUT', quantity: 16 })).toThrow(/stok tidak cukup/i)
    expect(() => applyMovement(empty, { kind: 'ADJUST_OUT', quantity: 1 })).toThrow(/stok tidak cukup/i)
  })

  it('refuses a bad quantity or a purchase without a cost', () => {
    for (const q of [0, -1, NaN, Infinity]) {
      expect(() => applyMovement({ quantity: 5, value: 500 }, { kind: 'OUT', quantity: q })).toThrow(/jumlah/i)
      expect(() => applyMovement(empty, { kind: 'IN', quantity: q, unitCost: 10 })).toThrow(/jumlah/i)
    }
    expect(() => applyMovement(empty, { kind: 'IN', quantity: 1 })).toThrow(/biaya/i)
    expect(() => applyMovement(empty, { kind: 'IN', quantity: 1, unitCost: 0 })).toThrow(/biaya/i)
    expect(() => applyMovement(empty, { kind: 'IN', quantity: 1, unitCost: NaN })).toThrow(/biaya/i)
  })

  it('over many awkward movements value never goes negative and ins minus outs equal the remaining value to the cent', () => {
    let state: StockState = empty
    let cost = 0
    const prices = [7.77, 13.13, 0.01, 1234.56, 99.99, 3.33]
    for (let i = 0; i < 200; i++) {
      if (i % 3 !== 2 || state.quantity === 0) {
        const r = applyMovement(state, { kind: 'IN', quantity: 1 + (i % 7) * 0.25, unitCost: prices[i % prices.length] })
        cost += r.totalCost; state = r.after
      } else {
        const q = i % 5 === 0 ? state.quantity : round4(state.quantity / 3)
        if (q <= 0) continue
        const r = applyMovement(state, { kind: 'OUT', quantity: q })
        cost -= r.totalCost; state = r.after
      }
      expect(state.quantity).toBeGreaterThanOrEqual(0)
      expect(state.value).toBeGreaterThanOrEqual(0)
      expect(round2(cost)).toBe(state.value)
    }
  })
})

describe('rounding', () => {
  it('rounds half a cent up even when the float sits just below it', () => {
    expect(round2(1.005)).toBe(1.01)
    expect(round2(4.015)).toBe(4.02)
    expect(round2(2.675)).toBe(2.68)
    expect(round2(36.5 * 0.11)).toBe(4.02)
  })
  it('is symmetric for negative amounts and never returns -0', () => {
    expect(round2(-4.015)).toBe(-4.02)
    expect(Object.is(round2(-0.001), 0)).toBe(true)
    expect(Object.is(round4(-0.00001), 0)).toBe(true)
  })
  it('keeps four decimals for quantities', () => {
    expect(round4(1.00005)).toBe(1.0001)
    expect(round4(2.5)).toBe(2.5)
  })
})
