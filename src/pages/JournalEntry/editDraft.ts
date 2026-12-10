import type { JournalLine } from '../../types/transaction.types'
import type { FormLine } from './JournalRow'

/** Saved lines → the string fields the journal form edits (used when editing a draft entry). */
export function formLinesFromEntry(lines: JournalLine[]): FormLine[] {
  return [...lines]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(l => ({
      id: l.id,
      account_id: l.account_id,
      type: l.type,
      amount: String(l.amount),
      description: l.description ?? '',
      party_id: l.party_id ?? '',
      due_date: l.due_date ?? '',
      ...(l.wh ? { wh_type_id: l.wh.type_id, wh_base: String(l.wh.base), ...(l.wh.party_id ? { wh_party_id: l.wh.party_id } : {}) } : {}),
    }))
}
