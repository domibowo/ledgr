import { describe, expect, it } from 'vitest'
import { formLinesFromEntry } from './editDraft'
import type { JournalLine } from '../../types/transaction.types'

const line = (over: Partial<JournalLine>): JournalLine => ({
  id: 'l1', entry_id: 'e1', account_id: 'a1', type: 'DEBIT', amount: 1500000, sort_order: 1, ...over,
})

describe('formLinesFromEntry', () => {
  it('turns saved lines into the strings the form edits, keeping each line id and its side', () => {
    const [d, c] = formLinesFromEntry([
      line({ id: 'l1', amount: 1500000, description: 'Sewa' }),
      line({ id: 'l2', type: 'CREDIT', amount: 1500000.5 }),
    ])
    expect(d).toMatchObject({ id: 'l1', account_id: 'a1', type: 'DEBIT', amount: '1500000', description: 'Sewa', party_id: '', due_date: '' })
    expect(c).toMatchObject({ id: 'l2', type: 'CREDIT', amount: '1500000.5', description: '' })
  })

  it('keeps the customer/vendor and due date of a receivable or payable line', () => {
    const [l] = formLinesFromEntry([line({ party_id: 'p1', due_date: '2026-12-31' })])
    expect(l).toMatchObject({ party_id: 'p1', due_date: '2026-12-31' })
  })

  it('restores the PPh withholding details so saving the edit does not drop the tax record', () => {
    const [l] = formLinesFromEntry([line({ type: 'CREDIT', wh: { type_id: 't1', base: 6000000, party_id: 'p9' } })])
    expect(l).toMatchObject({ wh_type_id: 't1', wh_base: '6000000', wh_party_id: 'p9' })
  })

  it('leaves the PPh fields off a line that has none', () => {
    const [l] = formLinesFromEntry([line({ wh: null })])
    expect(l.wh_type_id).toBeUndefined()
    expect(l.wh_base).toBeUndefined()
  })

  it('orders lines by sort_order', () => {
    const out = formLinesFromEntry([line({ id: 'b', sort_order: 2 }), line({ id: 'a', sort_order: 1 })])
    expect(out.map(l => l.id)).toEqual(['a', 'b'])
  })
})
