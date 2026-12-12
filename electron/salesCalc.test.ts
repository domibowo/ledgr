import { describe, expect, it } from 'vitest'
import { computeInvoice, invoiceStatus, isOverdue, nextInvoiceNumber, outstanding } from './salesCalc'

describe('computeInvoice', () => {
  it('a taxed line: 10 x 100.000 at 11% is 1.110.000', () => {
    const r = computeInvoice([{ quantity: 10, unit_price: 100_000, taxable: true }], 0.11)
    expect(r).toMatchObject({ subtotal: 1_000_000, taxableBase: 1_000_000, tax: 110_000, total: 1_110_000 })
    expect(r.lines).toEqual([{ subtotal: 1_000_000 }])
  })

  it('only the taxable lines carry PPN', () => {
    const r = computeInvoice([
      { quantity: 2, unit_price: 50_000, taxable: true },
      { quantity: 1, unit_price: 25_000, taxable: false },
    ], 0.11)
    expect(r).toMatchObject({ subtotal: 125_000, taxableBase: 100_000, tax: 11_000, total: 136_000 })
  })

  it('rounds to whole cents and the total is exactly subtotal plus tax', () => {
    const r = computeInvoice([{ quantity: 3, unit_price: 33_333.33, taxable: true }], 0.11)
    expect(r.lines[0].subtotal).toBe(99_999.99)
    expect(r.subtotal).toBe(99_999.99)
    expect(r.tax).toBe(11_000)
    expect(r.total).toBe(110_999.99)
  })

  it('rounds half a cent up even when the float product falls just below it', () => {
    expect(computeInvoice([{ quantity: 1, unit_price: 36.5, taxable: true }], 0.11).tax).toBe(4.02) // 4.015
  })

  it('a rate of 0 and an empty invoice give zeros', () => {
    expect(computeInvoice([{ quantity: 1, unit_price: 500, taxable: true }], 0)).toMatchObject({ tax: 0, total: 500 })
    expect(computeInvoice([], 0.11)).toMatchObject({ subtotal: 0, taxableBase: 0, tax: 0, total: 0, lines: [] })
  })

  it('refuses nonsense quantities, prices and rates', () => {
    const ok = { quantity: 1, unit_price: 1, taxable: true }
    expect(() => computeInvoice([{ ...ok, quantity: 0 }], 0.11)).toThrow(/jumlah/i)
    expect(() => computeInvoice([{ ...ok, quantity: -1 }], 0.11)).toThrow(/jumlah/i)
    expect(() => computeInvoice([{ ...ok, unit_price: -1 }], 0.11)).toThrow(/harga/i)
    expect(() => computeInvoice([{ ...ok, unit_price: NaN }], 0.11)).toThrow(/harga/i)
    expect(() => computeInvoice([ok], 1.5)).toThrow(/tarif/i)
    expect(() => computeInvoice([ok], -0.1)).toThrow(/tarif/i)
  })
})

describe('nextInvoiceNumber', () => {
  it('starts at 0001 for a year with no invoices', () => {
    expect(nextInvoiceNumber([], 2027)).toBe('FP-2027-0001')
  })
  it('takes the highest sequence of that year, ignoring other years and other text', () => {
    expect(nextInvoiceNumber(['FP-2027-0007', 'FP-2026-0099', 'X', 'FP-2027-0003'], 2027)).toBe('FP-2027-0008')
  })
  it('grows past four digits instead of wrapping', () => {
    expect(nextInvoiceNumber(['FP-2027-9999'], 2027)).toBe('FP-2027-10000')
  })
})

describe('status', () => {
  it('draft stays draft; issued becomes partial and paid by what was settled', () => {
    expect(invoiceStatus({ status: 'DRAFT', total: 1000, settled: 0 })).toBe('DRAFT')
    expect(invoiceStatus({ status: 'ISSUED', total: 1000, settled: 0 })).toBe('ISSUED')
    expect(invoiceStatus({ status: 'ISSUED', total: 1000, settled: 500 })).toBe('PARTIAL')
    expect(invoiceStatus({ status: 'ISSUED', total: 1000, settled: 1000 })).toBe('PAID')
    expect(invoiceStatus({ status: 'ISSUED', total: 1000, settled: 999.996 })).toBe('PAID')
  })
  it('outstanding is rounded and never negative', () => {
    expect(outstanding(1000, 250.5)).toBe(749.5)
    expect(outstanding(1000, 1000.004)).toBe(0)
  })
  it('only an unpaid issued invoice past its due date is overdue', () => {
    const base = { status: 'ISSUED' as const, total: 1000, settled: 0, due_date: '2027-07-15' }
    expect(isOverdue(base, '2027-07-16')).toBe(true)
    expect(isOverdue(base, '2027-07-15')).toBe(false)
    expect(isOverdue({ ...base, settled: 1000 }, '2027-08-01')).toBe(false)
    expect(isOverdue({ ...base, status: 'DRAFT' }, '2027-08-01')).toBe(false)
  })
})
