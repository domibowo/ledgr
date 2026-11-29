import type { Account } from './account.types'

export type PartyType = 'CUSTOMER' | 'VENDOR' | 'BOTH'

export interface Party {
  id: string
  company_id: string
  type: PartyType
  name: string
  npwp: string | null
  address: string | null
  email: string | null
  phone: string | null
  payment_terms_days: number
  is_active: number
  created_at: string
  updated_at: string
}

// What `parties:list` returns: the party plus numbers derived from journal lines.
export interface PartyWithBalance extends Party {
  usage_count: number
  /** Receivable owed to us (debit-normal AR_CONTROL lines). */
  ar_balance: number
  /** Payable we owe (credit-normal AP_CONTROL lines). */
  ap_balance: number
}

// Accounts whose lines are tracked per customer (AR) or per vendor (AP).
export type ControlKind = 'AR' | 'AP'

export const AR_CONTROL = 'AR_CONTROL'
export const AP_CONTROL = 'AP_CONTROL'

export function controlKindOf(account: Pick<Account, 'sub_type'> | undefined | null): ControlKind | null {
  if (account?.sub_type === AR_CONTROL) return 'AR'
  if (account?.sub_type === AP_CONTROL) return 'AP'
  return null
}

/** Parties that can sit on a receivable (customers) or payable (vendors) line. */
export function partyFitsKind(party: Pick<Party, 'type'>, kind: ControlKind): boolean {
  return party.type === 'BOTH' || party.type === (kind === 'AR' ? 'CUSTOMER' : 'VENDOR')
}
