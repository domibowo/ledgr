import { describe, expect, it } from 'vitest'
import {
  addDays, autoAllocate, bucketOf, buildAgingReport, checkAllocation, computeOpenItems, controlKindOf,
  diffDays, digitsOnly, isIsoDate, isValidNpwp, nameKey, originSide, remainingOf, round2,
  type AllocLine, type Allocation, type SubLine,
} from './subledger'

let seq = 0
const line = (o: Partial<SubLine> & Pick<SubLine, 'type' | 'amount'>): SubLine => ({
  id: `l${++seq}`, entryId: `e${seq}`, entryNumber: `JE-${String(seq).padStart(3, '0')}`, date: '2025-01-01',
  reference: null, description: '', isPosted: true, dueDate: null, partyId: 'p1', partyName: 'PT A', ...o,
})
const alloc = (originLineId: string, settlingLineId: string, amount: number): Allocation =>
  ({ id: `a${++seq}`, originLineId, settlingLineId, amount })

describe('helpers', () => {
  it('addDays crosses month/year boundaries and leap days', () => {
    expect(addDays('2025-01-31', 1)).toBe('2025-02-01')
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01')
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01')
    expect(addDays('2025-03-10', -10)).toBe('2025-02-28')
    expect(addDays('2025-01-15', 30)).toBe('2025-02-14')
  })

  it('diffDays is signed and calendar-exact', () => {
    expect(diffDays('2025-03-01', '2025-02-01')).toBe(28)
    expect(diffDays('2025-02-01', '2025-03-01')).toBe(-28)
    expect(diffDays('2025-01-01', '2025-01-01')).toBe(0)
    expect(diffDays('2025-03-31', '2025-03-01')).toBe(30) // no DST drift
  })

  it('isIsoDate rejects impossible dates', () => {
    expect(isIsoDate('2025-02-28')).toBe(true)
    expect(isIsoDate('2025-02-30')).toBe(false)
    expect(isIsoDate('2025-13-01')).toBe(false)
    expect(isIsoDate('25-01-01')).toBe(false)
    expect(isIsoDate(20250101)).toBe(false)
    expect(isIsoDate('2024-02-29')).toBe(true)
    expect(isIsoDate('2025-02-29')).toBe(false)
  })

  it('nameKey / digitsOnly / isValidNpwp / controlKindOf', () => {
    expect(nameKey(' PT.  Maju, Bersama ')).toBe(nameKey('pt maju bersama'))
    expect(nameKey('PT Maju')).not.toBe(nameKey('CV Maju'))
    expect(digitsOnly('01.234.567.8-901.000')).toBe('012345678901000')
    expect(isValidNpwp('01.234.567.8-901.000')).toBe(true)
    expect(isValidNpwp('3174012345678901')).toBe(true)
    expect(isValidNpwp('12345')).toBe(false)
    expect(controlKindOf('AR_CONTROL')).toBe('AR')
    expect(controlKindOf('AP_CONTROL')).toBe('AP')
    expect(controlKindOf('CASH_BANK')).toBeNull()
    expect(controlKindOf(null)).toBeNull()
  })

  it('round2 handles classic float traps', () => {
    expect(round2(0.1 + 0.2)).toBe(0.3)
    expect(round2(1.005)).toBe(1.01)
    expect(round2(2.675)).toBe(2.68)
  })
})

describe('bucketOf', () => {
  it.each([
    [-30, 'current'], [0, 'current'], [1, 'd1_30'], [30, 'd1_30'], [31, 'd31_60'], [60, 'd31_60'],
    [61, 'd61_90'], [90, 'd61_90'], [91, 'd90plus'], [1000, 'd90plus'],
  ])('%i days past due → %s', (days, bucket) => expect(bucketOf(days)).toBe(bucket))
})

describe('computeOpenItems', () => {
  it('an invoice with no allocation is fully open and aged from its due date', () => {
    const inv = line({ type: 'DEBIT', amount: 1000, date: '2025-01-10', dueDate: '2025-02-09' })
    const { origins, credits } = computeOpenItems([inv], [], 'AR', '2025-03-01')
    expect(credits).toEqual([])
    expect(origins).toHaveLength(1)
    expect(origins[0]).toMatchObject({ open: 1000, allocated: 0, daysPastDue: 20, bucket: 'd1_30' })
  })

  it('falls back to the entry date when there is no due date', () => {
    const inv = line({ type: 'DEBIT', amount: 100, date: '2025-01-01', dueDate: null })
    expect(computeOpenItems([inv], [], 'AR', '2025-01-31').origins[0].daysPastDue).toBe(30)
  })

  it('partial payment leaves the remainder open and the paid credit gone', () => {
    const inv = line({ type: 'DEBIT', amount: 1000 })
    const rec = line({ type: 'CREDIT', amount: 400 })
    const { origins, credits } = computeOpenItems([inv, rec], [alloc(inv.id, rec.id, 400)], 'AR', '2025-12-31')
    expect(origins[0].open).toBe(600)
    expect(credits).toEqual([])
  })

  it('a fully paid invoice disappears', () => {
    const inv = line({ type: 'DEBIT', amount: 1000 })
    const rec = line({ type: 'CREDIT', amount: 1000 })
    const r = computeOpenItems([inv, rec], [alloc(inv.id, rec.id, 1000)], 'AR', '2025-12-31')
    expect(r.origins).toEqual([])
    expect(r.credits).toEqual([])
  })

  it('an unallocated receipt is an unapplied credit', () => {
    const rec = line({ type: 'CREDIT', amount: 250 })
    expect(computeOpenItems([rec], [], 'AR', '2025-12-31').credits[0].open).toBe(250)
  })

  it('one receipt can settle several invoices and leave a remainder', () => {
    const i1 = line({ type: 'DEBIT', amount: 300 }), i2 = line({ type: 'DEBIT', amount: 500 })
    const rec = line({ type: 'CREDIT', amount: 900 })
    const r = computeOpenItems([i1, i2, rec], [alloc(i1.id, rec.id, 300), alloc(i2.id, rec.id, 500)], 'AR', '2025-12-31')
    expect(r.origins).toEqual([])
    expect(r.credits[0].open).toBe(100)
  })

  it('payables mirror receivables: CREDIT is the bill, DEBIT the payment', () => {
    const bill = line({ type: 'CREDIT', amount: 2000, dueDate: '2025-02-01' })
    const pay = line({ type: 'DEBIT', amount: 500 })
    expect(originSide('AP')).toBe('CREDIT')
    const r = computeOpenItems([bill, pay], [alloc(bill.id, pay.id, 500)], 'AP', '2025-02-11')
    expect(r.origins[0]).toMatchObject({ open: 1500, daysPastDue: 10, bucket: 'd1_30' })
    expect(r.credits).toEqual([])
  })

  it('is a true as-of view: later lines and allocations with a later partner are ignored', () => {
    const inv = line({ type: 'DEBIT', amount: 1000, date: '2025-01-10' })
    const rec = line({ type: 'CREDIT', amount: 1000, date: '2025-02-20' })
    const a = [alloc(inv.id, rec.id, 1000)]
    // Before the receipt: invoice still fully open, receipt not yet in the picture.
    const before = computeOpenItems([inv, rec], a, 'AR', '2025-02-01')
    expect(before.origins[0].open).toBe(1000)
    expect(before.credits).toEqual([])
    // After: settled.
    expect(computeOpenItems([inv, rec], a, 'AR', '2025-02-20').origins).toEqual([])
    // Before the invoice exists: nothing.
    expect(computeOpenItems([inv, rec], a, 'AR', '2025-01-09')).toEqual({ origins: [], credits: [] })
  })

  it('ignores floating-point dust', () => {
    const inv = line({ type: 'DEBIT', amount: 0.3 })
    const rec = line({ type: 'CREDIT', amount: 0.3 })
    expect(computeOpenItems([inv, rec], [alloc(inv.id, rec.id, 0.1 + 0.2)], 'AR', '2025-12-31').origins).toEqual([])
  })

  it('PROPERTY: sub-ledger total always ties to the control account balance on every date', () => {
    // Deterministic PRNG so a failure is reproducible.
    let s = 12345
    const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296)
    const days = (n: number) => addDays('2025-01-01', n)

    for (const kind of ['AR', 'AP'] as const) {
      for (let round = 0; round < 60; round++) {
        const lines: SubLine[] = []
        for (let i = 0; i < 4 + Math.floor(rnd() * 8); i++) {
          lines.push(line({
            type: rnd() < 0.55 ? originSide(kind) : (originSide(kind) === 'DEBIT' ? 'CREDIT' : 'DEBIT'),
            amount: Math.round(rnd() * 900_000) / 100 + 1,
            date: days(Math.floor(rnd() * 120)),
            dueDate: rnd() < 0.7 ? days(Math.floor(rnd() * 180)) : null,
            partyId: rnd() < 0.8 ? 'p1' : null,
          }))
        }
        // Build random *valid* allocations (same side rules, never exceeding remaining).
        const allocs: Allocation[] = []
        const origins = lines.filter(l => l.type === originSide(kind))
        const credits = lines.filter(l => l.type !== originSide(kind))
        for (let k = 0; k < 10; k++) {
          const o = origins[Math.floor(rnd() * origins.length)], c = credits[Math.floor(rnd() * credits.length)]
          if (!o || !c) break
          const cap = Math.min(remainingOf(o, allocs), remainingOf(c, allocs))
          if (cap <= 0.01) continue
          allocs.push(alloc(o.id, c.id, round2(cap * (0.2 + rnd() * 0.8))))
        }

        for (const asOf of [days(0), days(30), days(60), days(90), days(150)]) {
          const open = computeOpenItems(lines, allocs, kind, asOf)
          const report = buildAgingReport(open, kind, asOf)
          const ledger = round2(lines
            .filter(l => l.date <= asOf)
            .reduce((sum, l) => sum + (l.type === originSide(kind) ? l.amount : -l.amount), 0))
          expect(report.totals.total, `${kind} round ${round} asOf ${asOf}`).toBeCloseTo(ledger, 2)
        }
      }
    }
  })
})

describe('buildAgingReport', () => {
  const asOf = '2025-03-31'
  const mk = () => {
    const a1 = line({ type: 'DEBIT', amount: 100, partyId: 'pB', partyName: 'PT Beta', dueDate: '2025-03-31', entryNumber: 'JE-B1' }) // current
    const a2 = line({ type: 'DEBIT', amount: 200, partyId: 'pB', partyName: 'PT Beta', dueDate: '2025-03-01', entryNumber: 'JE-B2' }) // 30 → d1_30
    const a3 = line({ type: 'DEBIT', amount: 300, partyId: 'pA', partyName: 'CV Alpha', dueDate: '2025-01-15', entryNumber: 'JE-A1' }) // 75 → d61_90
    const a4 = line({ type: 'DEBIT', amount: 400, partyId: null, partyName: null, dueDate: '2024-01-01', entryNumber: 'JE-N1' }) // d90plus, no party
    const c1 = line({ type: 'CREDIT', amount: 50, partyId: 'pA', partyName: 'CV Alpha', entryNumber: 'JE-A2' })
    return computeOpenItems([a1, a2, a3, a4, c1], [], 'AR', asOf)
  }

  it('assigns every invoice to the right bucket and totals them', () => {
    const r = buildAgingReport(mk(), 'AR', asOf)
    expect(r.totals).toEqual({ current: 100, d1_30: 200, d31_60: 0, d61_90: 300, d90plus: 400, unapplied: -50, total: 950 })
    const byNum = Object.fromEntries(r.rows.map(x => [x.entryNumber, x]))
    expect(byNum['JE-B1'].buckets.current).toBe(100)
    expect(byNum['JE-B2'].buckets.d1_30).toBe(200)
    expect(byNum['JE-A1'].buckets.d61_90).toBe(300)
    expect(byNum['JE-N1'].buckets.d90plus).toBe(400)
  })

  it('shows unapplied credits as a negative amount in their own column', () => {
    const credit = buildAgingReport(mk(), 'AR', asOf).rows.find(x => x.kind === 'credit')!
    expect(credit).toMatchObject({ open: -50, unapplied: -50 })
    expect(Object.values(credit.buckets).every(v => v === 0)).toBe(true)
  })

  it('sorts parties alphabetically, "no party" last, invoices before credits, due date ascending', () => {
    const r = buildAgingReport(mk(), 'AR', asOf)
    expect(r.rows.map(x => x.entryNumber)).toEqual(['JE-A1', 'JE-A2', 'JE-B2', 'JE-B1', 'JE-N1'])
  })

  it('empty input yields zero totals', () => {
    const r = buildAgingReport({ origins: [], credits: [] }, 'AP', asOf)
    expect(r).toMatchObject({ kind: 'AP', asOf, rows: [], totals: { total: 0, unapplied: 0, current: 0 } })
  })
})

describe('autoAllocate', () => {
  const o = (id: string, date: string, dueDate: string | null, open: number, entryNumber = id) => ({ id, date, dueDate, open, entryNumber })

  it('pays the oldest due date first and stops when the credit runs out', () => {
    const r = autoAllocate(700, [o('c', '2025-03-01', '2025-04-01', 500), o('a', '2025-01-01', '2025-02-01', 300), o('b', '2025-02-01', '2025-03-01', 400)])
    expect(r).toEqual([{ originLineId: 'a', amount: 300 }, { originLineId: 'b', amount: 400 }])
  })

  it('splits a credit across a partially covered invoice', () => {
    const r = autoAllocate(450, [o('a', '2025-01-01', '2025-02-01', 300), o('b', '2025-02-01', '2025-03-01', 400)])
    expect(r).toEqual([{ originLineId: 'a', amount: 300 }, { originLineId: 'b', amount: 150 }])
  })

  it('never allocates more than the credit even when invoices are larger', () => {
    expect(autoAllocate(50, [o('a', '2025-01-01', null, 300)])).toEqual([{ originLineId: 'a', amount: 50 }])
  })

  it('leaves a remainder unallocated when invoices are smaller than the credit', () => {
    const r = autoAllocate(1000, [o('a', '2025-01-01', null, 300)])
    expect(r).toEqual([{ originLineId: 'a', amount: 300 }])
  })

  it('uses invoice date then entry number as tie-breakers, and handles nothing to do', () => {
    const r = autoAllocate(100, [o('x', '2025-02-01', '2025-03-01', 100, 'JE-2'), o('y', '2025-01-01', '2025-03-01', 100, 'JE-9')])
    expect(r[0].originLineId).toBe('y')
    expect(autoAllocate(0, [o('a', '2025-01-01', null, 10)])).toEqual([])
    expect(autoAllocate(100, [])).toEqual([])
  })

  it('does not accumulate float error', () => {
    const r = autoAllocate(0.3, [o('a', '2025-01-01', null, 0.1), o('b', '2025-01-02', null, 0.2)])
    expect(r.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(0.3, 10)
  })
})

describe('checkAllocation', () => {
  const base = (o: Partial<AllocLine>): AllocLine => ({ ...line({ type: 'DEBIT', amount: 1000 }), companyId: 'c1', kind: 'AR', ...o })
  const origin = base({ type: 'DEBIT' })
  const credit = base({ type: 'CREDIT', amount: 600 })
  const ok = (o = origin, c = credit, amt = 400, or = 1000, cr = 600) => checkAllocation(o, c, amt, or, cr)

  it('accepts a normal allocation, including exactly the remaining amount', () => {
    expect(ok()).toBeNull()
    expect(ok(origin, credit, 600)).toBeNull()
    expect(ok(origin, credit, 1000, 1000, 1000)).toBeNull()
  })
  it('rejects bad amounts', () => {
    for (const bad of [0, -5, NaN, Infinity, 0.001]) expect(ok(origin, credit, bad)).toBe('amount')
  })
  it('rejects exceeding either side', () => {
    expect(ok(origin, credit, 700)).toBe('exceeds_credit')
    expect(ok(origin, credit, 500, 400, 600)).toBe('exceeds_origin')
  })
  it('rejects same line, other company, other kind, same side', () => {
    expect(ok(origin, origin)).toBe('self')
    expect(ok(origin, base({ type: 'CREDIT', companyId: 'c2' }))).toBe('company')
    expect(ok(origin, base({ type: 'CREDIT', kind: 'AP' }))).toBe('kind')
    expect(ok(origin, base({ type: 'DEBIT' }))).toBe('side')
    // An AR "origin" must be a DEBIT; passing a CREDIT as origin is a side error.
    expect(ok(credit, origin)).toBe('side')
  })
  it('rejects lines without a kind', () => {
    expect(ok(base({ kind: null }), base({ type: 'CREDIT', kind: null }))).toBe('kind')
  })
  it('requires the same, non-null party', () => {
    expect(ok(base({ partyId: null }), credit)).toBe('party_missing')
    expect(ok(origin, base({ type: 'CREDIT', partyId: null }))).toBe('party_missing')
    expect(ok(origin, base({ type: 'CREDIT', partyId: 'other' }))).toBe('party_mismatch')
  })
  it('requires both entries to be posted', () => {
    expect(ok(base({ isPosted: false }), credit)).toBe('not_posted')
    expect(ok(origin, base({ type: 'CREDIT', isPosted: false }))).toBe('not_posted')
  })
  it('payables: origin is the CREDIT side', () => {
    const bill = base({ kind: 'AP', type: 'CREDIT' }), pay = base({ kind: 'AP', type: 'DEBIT' })
    expect(ok(bill, pay)).toBeNull()
    expect(ok(pay, bill)).toBe('side')
  })
})

describe('remainingOf', () => {
  it('subtracts allocations on either side of a line', () => {
    const inv = line({ type: 'DEBIT', amount: 1000 }), rec = line({ type: 'CREDIT', amount: 700 })
    const a = [alloc(inv.id, rec.id, 300), alloc(inv.id, rec.id, 200)]
    expect(remainingOf(inv, a)).toBe(500)
    expect(remainingOf(rec, a)).toBe(200)
    expect(remainingOf(inv, [])).toBe(1000)
  })
})
