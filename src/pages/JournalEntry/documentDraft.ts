import type { Account } from '../../types/account.types'
import type { Company } from '../../types/company.types'
import type { DocumentParty, ParsedDocument } from '../../lib/db'

// Which side of the transaction the active company is on.
export type Direction = 'purchase' | 'sale'

export type PrefillLine = {
  account_id: string
  type: 'DEBIT' | 'CREDIT'
  amount: string
  description: string
  // Accounts that can be chosen without asking the user (the VAT accounts), resolved
  // by sub_type once the chart of accounts has loaded.
  autoSubType?: 'PPN_MASUKAN' | 'PPN_KELUARAN'
}

export type JournalPrefill = {
  date: string
  description: string
  reference: string
  lines: PrefillLine[]
  source: { token: string; fileName: string }
}

export type ReviewValues = {
  date: string
  number: string
  counterparty: string
  direction: Direction
  subtotal: string
  ppn: string
  total: string
}

const digitsOnly = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

function normalizeName(name: string | null | undefined): string {
  return (name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !['pt', 'cv', 'ud', 'pd', 'tbk', 'persero'].includes(w))
    .join(' ')
}

// Deliberately loose (one name containing the other) because the same company shows
// up as "PT MAJU BERSAMA" on one document and "PT Maju Bersama Indonesia" on another.
function namesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeName(a)
  const y = normalizeName(b)
  if (x.length < 5 || y.length < 5) return false
  return x === y || x.includes(y) || y.includes(x)
}

// Works out whether the active company is the buyer or the seller on the document,
// by NPWP first (exact) and company name second. Returns null when it can't tell —
// the review screen then asks the user instead of guessing.
export function detectDirection(parsed: ParsedDocument, company: Company | null): Direction | null {
  if (!company) return null
  const npwp = digitsOnly(company.npwp)
  const isCompany = (p: DocumentParty) =>
    (npwp.length >= 15 && digitsOnly(p.npwp) === npwp) ||
    namesMatch(p.name, company.name) ||
    namesMatch(p.name, company.legal_name)
  const asBuyer = isCompany(parsed.buyer)
  const asSeller = isCompany(parsed.seller)
  if (asBuyer && !asSeller) return 'purchase'
  if (asSeller && !asBuyer) return 'sale'
  return null
}

export function counterpartyFor(parsed: ParsedDocument, direction: Direction): string {
  return (direction === 'purchase' ? parsed.seller.name : parsed.buyer.name) ?? ''
}

const num = (s: string) => {
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : 0
}
const str = (n: number) => (n === 0 ? '' : String(Math.round(n * 100) / 100))

type T = (id: string, en: string) => string

// Turns the reviewed values into a journal skeleton. Expense/revenue and cash/payable
// accounts are left for the user to pick (the document can't tell us which ones); the
// VAT line is the only one we can fill reliably.
export function buildPrefill(
  v: ReviewValues,
  source: { token: string; fileName: string },
  t: T,
): JournalPrefill {
  const total = num(v.total)
  const ppn = num(v.ppn)
  const net = v.subtotal.trim() !== '' ? num(v.subtotal) : total - ppn
  const hasPpn = ppn > 0

  const lines: PrefillLine[] =
    v.direction === 'purchase'
      ? [
          { account_id: '', type: 'DEBIT', amount: str(net), description: '' },
          ...(hasPpn
            ? [{ account_id: '', type: 'DEBIT' as const, amount: str(ppn), description: '', autoSubType: 'PPN_MASUKAN' as const }]
            : []),
          { account_id: '', type: 'CREDIT', amount: str(total), description: '' },
        ]
      : [
          { account_id: '', type: 'DEBIT', amount: str(total), description: '' },
          { account_id: '', type: 'CREDIT', amount: str(net), description: '' },
          ...(hasPpn
            ? [{ account_id: '', type: 'CREDIT' as const, amount: str(ppn), description: '', autoSubType: 'PPN_KELUARAN' as const }]
            : []),
        ]

  const party = v.counterparty.trim()
  const number = v.number.trim()
  const base =
    v.direction === 'purchase'
      ? party ? t(`Pembelian dari ${party}`, `Purchase from ${party}`) : t('Pembelian', 'Purchase')
      : party ? t(`Penjualan kepada ${party}`, `Sale to ${party}`) : t('Penjualan', 'Sale')

  return {
    date: v.date,
    description: number ? `${base} — ${number}` : base,
    reference: number,
    lines,
    source,
  }
}

// Resolves an `autoSubType` to a concrete account id, or '' if the chart has none.
export function accountForSubType(accounts: Account[], subType: string): string {
  return accounts.find(a => a.sub_type === subType && !a.is_header && a.is_active !== 0)?.id ?? ''
}
