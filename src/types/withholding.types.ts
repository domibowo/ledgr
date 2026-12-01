import type { Account } from './account.types'

export const PPH_PAYABLE = 'PPH_PAYABLE'
export const PPH_PREPAID = 'PPH_PREPAID'

export type WithholdingArticle = 'PPH23' | 'PPH4_2'
export type WithholdingDirection = 'WITHHELD' | 'RECEIVED'

export const ARTICLE_LABEL: Record<WithholdingArticle, string> = { PPH23: 'PPh 23', PPH4_2: 'PPh 4(2)' }

/** WITHHELD for an account tagged "PPh payable", RECEIVED for "prepaid PPh"; null for any other account. */
export function withholdingDirectionOf(account: Pick<Account, 'sub_type'> | undefined | null): WithholdingDirection | null {
  if (account?.sub_type === PPH_PAYABLE) return 'WITHHELD'
  if (account?.sub_type === PPH_PREPAID) return 'RECEIVED'
  return null
}

export type WithholdingType = {
  id: string; company_id: string; article: WithholdingArticle; name: string
  /** Percent; null = not filled in yet. */
  rate: number | null
  non_npwp_multiplier: number
  tax_object_code: string | null
  note: string | null
  is_active: number
  sort_order: number
}

export type WithholdingRecord = {
  id: string; direction: WithholdingDirection; entry_id: string; line_id: string | null; type_id: string
  article: WithholdingArticle; type_name: string; tax_object_code: string | null
  party_id: string | null; party_name: string | null; party_npwp: string | null
  date: string; masa: string; base: number; rate: number; tax: number
  proof_number: string | null; proof_date: string | null
  entry_number: string; is_posted: number; entry_desc: string
}

export type WithholdingSummary = {
  masa: string
  direction: WithholdingDirection
  rows: { article: string; type_name: string; count: number; base: number; tax: number; without_proof: number }[]
  totalBase: number
  totalTax: number
  count: number
  withoutProof: number
  /** What was posted to the tagged PPh accounts in the month, straight from the journal. */
  ledgerAmount: number
  difference: number
  accountsTagged: number
}

export type UnifikasiReport = {
  masa: string; dueDeposit: string; dueReport: string
  groups: { article: string; typeName: string; code: string | null; count: number; base: number; tax: number; issued: number }[]
  count: number; base: number; tax: number; issued: number; drafts: number
  ledger: { accountsTagged: number; postedCredits: number; difference: number }
  payment: { status: 'NOTHING_DUE' | 'PAID_ON_TIME' | 'PAID_LATE' | 'OPEN' | 'OVERDUE'; paid: number; outstanding: number; lastPaymentDate: string | null; deposits: { date: string; entryNumber: string | null; amount: number; applied: number }[]; unallocatedCredit: number }
  records: { id: string; date: string; party: string | null; npwpOk: boolean; type: string; article: string; code: string | null; base: number; rate: number; tax: number; proofNumber: string | null }[]
  notes: string[]
}
