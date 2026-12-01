import type { Account } from '../../types/account.types'
import type { Company } from '../../types/company.types'
import type { DocumentKind, DocumentParty, ParsedDocument, SuggestedAccount } from '../../lib/db'
import { digitsOnly, namesMatch } from '../../lib/partyMatch'
import { computeTax, effectiveRate } from '../../../electron/withholding'

// Which side of the transaction the active company is on.
export type Direction = 'purchase' | 'sale'

export type PrefillLine = {
  account_id: string
  type: 'DEBIT' | 'CREDIT'
  amount: string
  description: string
  // Accounts that can be chosen without asking the user (VAT, and the receivable/payable
  // control account), resolved by sub_type once the chart of accounts has loaded.
  autoSubType?: 'PPN_MASUKAN' | 'PPN_KELUARAN' | 'AR_CONTROL' | 'AP_CONTROL' | 'PPH_PAYABLE' | 'PPH_PREPAID'
  /** Withholding details of a PPh line (type from the catalog, the base it is computed on, and who it is withheld from/by). */
  wh_type_id?: string
  wh_base?: string
  wh_party_id?: string
  /** Customer/vendor, only on the receivable/payable (total) line. */
  party_id?: string
  /** YYYY-MM-DD; absent = automatic (entry date + the party's payment terms). */
  due_date?: string
}

export type JournalPrefill = {
  date: string
  description: string
  reference: string
  lines: PrefillLine[]
  source: { token: string; fileName: string }
  /** Things the form filled in on its own and the user should double-check. */
  hints?: string[]
}

export type ReviewValues = {
  date: string
  number: string
  counterparty: string
  direction: Direction
  subtotal: string
  ppn: string
  total: string
  /** Saved customer/vendor this document is booked against; '' = none. */
  partyId: string
  /** YYYY-MM-DD; '' = automatic. */
  dueDate: string
  /** Withholding type (PPh 23 / 4(2)) applied to this document; '' = no PPh withheld. */
  whTypeId: string
  /** The amount the PPh is computed on; '' = the document's subtotal (DPP). */
  whBase: string
}

/** The document's amount before VAT: the subtotal when read, else total minus PPN. */
export function netOf(v: Pick<ReviewValues, 'subtotal' | 'total' | 'ppn'>): number {
  const total = parseFloat(v.total) || 0
  const ppn = parseFloat(v.ppn) || 0
  return v.subtotal.trim() !== '' ? parseFloat(v.subtotal) || 0 : total - ppn
}

export type WithholdingType = { id: string; name: string; rate: number | null; non_npwp_multiplier: number; is_active: number }

export type WithholdingChoice = {
  typeId: string
  base: number
  /** Percent actually applied (the type's rate, times its multiplier when the party has no valid NPWP). */
  ratePercent: number
  tax: number
  partyId: string
  typeName: string
}

/**
 * The PPh to withhold on this document, or null when none applies (no type chosen, no rate filled in the
 * catalog, a base of 0, or a tax that would swallow the whole amount payable/receivable).
 */
export function withholdingFor(v: ReviewValues, type: WithholdingType | undefined, hasNpwp: boolean): WithholdingChoice | null {
  if (!v.whTypeId || !type || type.rate === null) return null
  const base = v.whBase.trim() !== '' ? parseFloat(v.whBase) || 0 : netOf(v)
  const ratePercent = effectiveRate(type.rate, type.non_npwp_multiplier, hasNpwp)
  const tax = computeTax(base, ratePercent)
  if (!(tax > 0) || tax >= (parseFloat(v.total) || 0)) return null
  return { typeId: type.id, base, ratePercent, tax, partyId: v.partyId, typeName: type.name }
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

/** The other side of the document (name + NPWP), for matching against saved parties. */
export function counterpartyParty(parsed: ParsedDocument, direction: Direction): DocumentParty {
  return direction === 'purchase' ? parsed.seller : parsed.buyer
}

const num = (s: string) => {
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : 0
}
const str = (n: number) => (n === 0 ? '' : String(Math.round(n * 100) / 100))

type T = (id: string, en: string) => string

export type PrefillOptions = {
  kind: DocumentKind
  /** Whether the chart of accounts has a receivable/payable control account for this side. */
  controlAvailable: boolean
  /** Name of the chosen party, for the hint text. */
  partyName?: string
  /** What this party's earlier documents were booked to. */
  suggested?: SuggestedAccount | null
  /** PPh withheld on this document (see withholdingFor): by us on a purchase, by the customer on a sale. */
  withholding?: WithholdingChoice | null
}

// Turns the reviewed values into a journal skeleton. The document can't tell us which
// expense/revenue or cash account is right, so those stay empty — unless we can say
// something grounded: the VAT account (by its tag), the receivable/payable control account
// for an invoice (a bill is owed, a till receipt is not), and the account this same party's
// earlier documents were booked to.
export function buildPrefill(
  v: ReviewValues,
  source: { token: string; fileName: string },
  t: T,
  opts: PrefillOptions = { kind: 'unknown', controlAvailable: false },
): JournalPrefill {
  const total = num(v.total)
  const ppn = num(v.ppn)
  const net = v.subtotal.trim() !== '' ? num(v.subtotal) : total - ppn
  const hasPpn = ppn > 0

  const useControl = opts.controlAvailable && opts.kind !== 'receipt'
  const suggestedId = opts.suggested?.accountId ?? ''
  // The receivable/payable line carries the party and due date.
  const owed = (subType: 'AR_CONTROL' | 'AP_CONTROL'): Pick<PrefillLine, 'autoSubType' | 'party_id' | 'due_date'> =>
    useControl
      ? { autoSubType: subType, ...(v.partyId ? { party_id: v.partyId } : {}), ...(v.dueDate ? { due_date: v.dueDate } : {}) }
      : {}

  // PPh withheld on the document: the vendor is owed that much less (purchase), or the customer pays that
  // much less (sale), and the tax is booked on its own line with the withholding details.
  const wh = opts.withholding && opts.withholding.tax > 0 && opts.withholding.tax < total ? opts.withholding : null
  const payable = wh ? total - wh.tax : total
  const whDetails = wh ? { wh_type_id: wh.typeId, wh_base: str(wh.base), ...(wh.partyId ? { wh_party_id: wh.partyId } : {}) } : {}

  const lines: PrefillLine[] =
    v.direction === 'purchase'
      ? [
          { account_id: suggestedId, type: 'DEBIT', amount: str(net), description: '' },
          ...(hasPpn
            ? [{ account_id: '', type: 'DEBIT' as const, amount: str(ppn), description: '', autoSubType: 'PPN_MASUKAN' as const }]
            : []),
          { account_id: '', type: 'CREDIT', amount: str(payable), description: '', ...owed('AP_CONTROL') },
          ...(wh ? [{ account_id: '', type: 'CREDIT' as const, amount: str(wh.tax), description: '', autoSubType: 'PPH_PAYABLE' as const, ...whDetails }] : []),
        ]
      : [
          { account_id: '', type: 'DEBIT', amount: str(payable), description: '', ...owed('AR_CONTROL') },
          ...(wh ? [{ account_id: '', type: 'DEBIT' as const, amount: str(wh.tax), description: '', autoSubType: 'PPH_PREPAID' as const, ...whDetails }] : []),
          { account_id: suggestedId, type: 'CREDIT', amount: str(net), description: '' },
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

  const hints: string[] = []
  if (opts.suggested) {
    hints.push(t(
      `Akun ${opts.suggested.code} — ${opts.suggested.name} diisi dari ${opts.suggested.uses} jurnal sebelumnya untuk ${opts.partyName ?? 'pihak ini'}. Ganti kalau tidak sesuai.`,
      `Account ${opts.suggested.code} — ${opts.suggested.name} was filled in from ${opts.suggested.uses} earlier journal(s) for ${opts.partyName ?? 'this party'}. Change it if it does not fit.`,
    ))
  }
  if (useControl) {
    hints.push(v.direction === 'purchase'
      ? t('Baris total diarahkan ke akun utang usaha (tagihan belum dibayar). Untuk pembelian tunai, ganti dengan akun Kas.', 'The total line is booked to accounts payable (an unpaid bill). For a cash purchase, change it to a cash account.')
      : t('Baris total diarahkan ke akun piutang usaha (tagihan belum diterima). Untuk penjualan tunai, ganti dengan akun Kas.', 'The total line is booked to accounts receivable (not yet collected). For a cash sale, change it to a cash account.'))
  }

  if (wh) {
    const rate = String(Math.round(wh.ratePercent * 10000) / 10000)
    hints.push(v.direction === 'purchase'
      ? t(`PPh ${wh.typeName.replace(/^PPh [^—]*— /, '')} ${rate}% dari ${wh.base.toLocaleString('id-ID')} = ${wh.tax.toLocaleString('id-ID')} dipotong: utang ke pemasok dikurangi sebesar itu dan PPh dicatat di akun utang PPh. Pilih akun PPh yang tepat bila ada beberapa.`, `PPh ${rate}% of ${wh.base.toLocaleString('en-US')} = ${wh.tax.toLocaleString('en-US')} is withheld: the payable to the vendor is reduced by that and the tax is booked to the PPh payable account. Choose the right PPh account if there are several.`)
      : t(`PPh ${rate}% dari ${wh.base.toLocaleString('id-ID')} = ${wh.tax.toLocaleString('id-ID')} dipotong pelanggan: piutang dikurangi sebesar itu dan PPh dicatat sebagai PPh dibayar dimuka (kredit pajak).`, `PPh ${rate}% of ${wh.base.toLocaleString('en-US')} = ${wh.tax.toLocaleString('en-US')} is withheld by the customer: the receivable is reduced by that and the tax is booked as prepaid PPh (a tax credit).`))
  }

  return {
    date: v.date,
    description: number ? `${base} — ${number}` : base,
    reference: number,
    lines,
    source,
    ...(hints.length > 0 ? { hints } : {}),
  }
}

// Resolves an `autoSubType` to a concrete account id, or '' if the chart has none.
export function accountForSubType(accounts: Account[], subType: string): string {
  return accounts.find(a => a.sub_type === subType && !a.is_header && a.is_active !== 0)?.id ?? ''
}
