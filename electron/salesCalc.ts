// Sales invoice arithmetic, numbering and status as pure functions (no electron / sqlite), so they can be unit-tested
// on their own. Money is whole cents, quantities 4 decimals.
import { round2, round4 } from './inventoryCosting'

export type CalcLine = { quantity: number; unit_price: number; taxable: boolean }

export function computeInvoice(lines: CalcLine[], taxRate: number) {
  if (typeof taxRate !== 'number' || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 1) {
    throw new Error('Tarif PPN harus antara 0 dan 1.')
  }
  const out = lines.map(l => {
    if (typeof l.quantity !== 'number' || !Number.isFinite(l.quantity) || round4(l.quantity) <= 0) {
      throw new Error('Jumlah setiap baris harus berupa angka lebih dari nol.')
    }
    if (typeof l.unit_price !== 'number' || !Number.isFinite(l.unit_price) || l.unit_price < 0) {
      throw new Error('Harga setiap baris harus berupa angka nol atau lebih.')
    }
    return { subtotal: round2(round4(l.quantity) * l.unit_price), taxable: !!l.taxable }
  })
  const subtotal = round2(out.reduce((s, l) => s + l.subtotal, 0))
  const taxableBase = round2(out.filter(l => l.taxable).reduce((s, l) => s + l.subtotal, 0))
  const tax = round2(taxableBase * taxRate)
  return { lines: out.map(l => ({ subtotal: l.subtotal })), subtotal, taxableBase, tax, total: round2(subtotal + tax) }
}

/** `FP-<year>-<NNNN>`: the highest sequence already used for that year plus one. Other years and other text are ignored. */
export function nextInvoiceNumber(existing: string[], year: number): string {
  const re = new RegExp(`^FP-${year}-(\\d+)$`)
  const highest = existing.reduce((max, n) => {
    const m = re.exec(n)
    return m ? Math.max(max, Number(m[1])) : max
  }, 0)
  return `FP-${year}-${String(highest + 1).padStart(4, '0')}`
}

export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID'

export const outstanding = (total: number, settled: number) => Math.max(0, round2(total - settled))

export function invoiceStatus(i: { status: 'DRAFT' | 'ISSUED'; total: number; settled: number }): InvoiceStatus {
  if (i.status === 'DRAFT') return 'DRAFT'
  if (outstanding(i.total, i.settled) <= 0.005) return 'PAID'
  return i.settled > 0.005 ? 'PARTIAL' : 'ISSUED'
}

export function isOverdue(i: { status: 'DRAFT' | 'ISSUED'; total: number; settled: number; due_date: string }, today: string): boolean {
  return i.status === 'ISSUED' && outstanding(i.total, i.settled) > 0.005 && i.due_date < today
}
