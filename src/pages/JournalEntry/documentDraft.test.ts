import { describe, expect, it } from 'vitest'
import { buildPrefill, netOf, withholdingFor, type ReviewValues, type WithholdingType } from './documentDraft'

const t = (id: string) => id
const values = (o: Partial<ReviewValues> = {}): ReviewValues => ({
  date: '2026-11-10', number: 'INV-9', counterparty: 'CV Rekan', direction: 'purchase', subtotal: '10000000', ppn: '1100000', total: '11100000',
  partyId: 'p1', dueDate: '', whTypeId: '', whBase: '', ...o,
})
const jasa: WithholdingType = { id: 'type-jasa', name: 'PPh 23 — Jasa konsultan', rate: 2, non_npwp_multiplier: 2, is_active: 1 }
const sum = (lines: { type: string; amount: string }[], type: string) => lines.filter(l => l.type === type).reduce((s, l) => s + Number(l.amount), 0)

describe('netOf', () => {
  it('is the subtotal when read, else the total less PPN', () => {
    expect(netOf({ subtotal: '10000000', ppn: '1100000', total: '11100000' })).toBe(10_000_000)
    expect(netOf({ subtotal: '', ppn: '1100000', total: '11100000' })).toBe(10_000_000)
  })
})

describe('withholdingFor', () => {
  it('rate x base on the DPP, not on PPN', () => {
    const c = withholdingFor(values({ whTypeId: jasa.id }), jasa, true)
    expect(c).toMatchObject({ base: 10_000_000, ratePercent: 2, tax: 200_000, typeId: jasa.id, partyId: 'p1' })
  })
  it('doubles the rate for a party without a valid NPWP, as the type\'s multiplier says', () => {
    expect(withholdingFor(values({ whTypeId: jasa.id }), jasa, false)).toMatchObject({ ratePercent: 4, tax: 400_000 })
  })
  it('an edited base wins over the subtotal', () => {
    expect(withholdingFor(values({ whTypeId: jasa.id, whBase: '6000000' }), jasa, true)?.tax).toBe(120_000)
  })
  it('is null when nothing applies: no type, no rate in the catalog, no base, or a tax larger than the document', () => {
    expect(withholdingFor(values(), jasa, true)).toBeNull()
    expect(withholdingFor(values({ whTypeId: 'x' }), { ...jasa, id: 'x', rate: null }, true)).toBeNull()
    expect(withholdingFor(values({ whTypeId: jasa.id, subtotal: '', ppn: '', total: '' }), jasa, true)).toBeNull()
    expect(withholdingFor(values({ whTypeId: jasa.id, whBase: '999999999' }), jasa, true)).toBeNull()
  })
})

describe('buildPrefill with withholding', () => {
  const src = { token: 'tok', fileName: 'inv.pdf' }
  const opts = (v: ReviewValues, tax = true) => ({ kind: 'invoice' as const, controlAvailable: true, withholding: tax ? withholdingFor(v, jasa, true) : null })

  it('purchase: the vendor is owed total minus PPh, the PPh sits on its own credit line with its details, and the entry balances', () => {
    const v = values({ whTypeId: jasa.id })
    const p = buildPrefill(v, src, t, opts(v))
    const ap = p.lines.find(l => l.autoSubType === 'AP_CONTROL')!
    const pph = p.lines.find(l => l.autoSubType === 'PPH_PAYABLE')!
    expect(ap).toMatchObject({ type: 'CREDIT', amount: '10900000', party_id: 'p1' })
    expect(pph).toMatchObject({ type: 'CREDIT', amount: '200000', wh_type_id: jasa.id, wh_base: '10000000', wh_party_id: 'p1' })
    expect(sum(p.lines, 'DEBIT')).toBe(sum(p.lines, 'CREDIT'))
    expect(p.hints?.some(h => /200\.000/.test(h))).toBe(true)
  })

  it('sale: the customer pays total minus PPh and the PPh is a debit on the prepaid-tax line', () => {
    const v = values({ direction: 'sale', ppn: '1100000' })
    const p = buildPrefill(v, src, t, { kind: 'invoice', controlAvailable: true, withholding: withholdingFor({ ...v, whTypeId: jasa.id }, jasa, true) })
    expect(p.lines.find(l => l.autoSubType === 'AR_CONTROL')).toMatchObject({ type: 'DEBIT', amount: '10900000' })
    expect(p.lines.find(l => l.autoSubType === 'PPH_PREPAID')).toMatchObject({ type: 'DEBIT', amount: '200000', wh_type_id: jasa.id })
    expect(sum(p.lines, 'DEBIT')).toBe(sum(p.lines, 'CREDIT'))
  })

  it('without PPh the lines are exactly what they were, and a receipt (no control account) still nets the tax off the cash line', () => {
    const v = values()
    const plain = buildPrefill(v, src, t, opts(v, false))
    expect(plain.lines.some(l => l.autoSubType === 'PPH_PAYABLE' || l.wh_type_id)).toBe(false)
    expect(plain.lines.find(l => l.type === 'CREDIT')?.amount).toBe('11100000')
    const w = values({ whTypeId: jasa.id })
    const receipt = buildPrefill(w, src, t, { kind: 'receipt', controlAvailable: false, withholding: withholdingFor(w, jasa, true) })
    expect(receipt.lines.find(l => !l.autoSubType && l.type === 'CREDIT')?.amount).toBe('10900000')
    expect(sum(receipt.lines, 'DEBIT')).toBe(sum(receipt.lines, 'CREDIT'))
  })

  it('a party without a saved record still gets the tax line, but no party on it', () => {
    const v = values({ whTypeId: jasa.id, partyId: '' })
    const pph = buildPrefill(v, src, t, opts(v)).lines.find(l => l.autoSubType === 'PPH_PAYABLE')!
    expect(pph.wh_party_id).toBeUndefined()
  })
})
