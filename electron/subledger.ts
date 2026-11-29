// Pure helpers for the receivable/payable sub-ledger (no electron / sqlite imports, so
// they can be unit-tested on their own).
//
// The sub-ledger is a *view over journal lines* posted to "control" accounts: a line on an
// AR_CONTROL account is a receivable item for one customer, a line on an AP_CONTROL account
// a payable item for one vendor. The journal stays the single source of truth.

export const AR_CONTROL = 'AR_CONTROL'
export const AP_CONTROL = 'AP_CONTROL'
export const CONTROL_SUB_TYPES = [AR_CONTROL, AP_CONTROL] as const

export type ControlKind = 'AR' | 'AP'

export function controlKindOf(subType: string | null | undefined): ControlKind | null {
  if (subType === AR_CONTROL) return 'AR'
  if (subType === AP_CONTROL) return 'AP'
  return null
}

export const PARTY_TYPES = ['CUSTOMER', 'VENDOR', 'BOTH'] as const
export type PartyType = (typeof PARTY_TYPES)[number]

export const digitsOnly = (s: string) => s.replace(/\D/g, '')

// Comparison key for "is this the same party name": case, punctuation and runs of
// whitespace are ignored, but legal-form prefixes (PT/CV/UD) are kept — "PT Maju" and
// "CV Maju" are different parties.
export const nameKey = (s: string) =>
  s.toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

// Calendar-date arithmetic done in UTC so a DST change or the machine's time zone can
// never shift the result by a day.
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

// An Indonesian NPWP is 15 digits (old format) or 16 (NIK-based, current).
export const isValidNpwp = (s: string) => {
  const n = digitsOnly(s).length
  return n === 15 || n === 16
}

// ── Open items, allocation and aging ─────────────────────────────────────────────────────
//
// Terminology (shown for receivables; payables mirror it):
//   origin  = a line on the normal-balance side of the control account (AR: DEBIT) — an invoice
//   credit  = a line on the opposite side (AR: CREDIT) — a receipt, credit note or write-off
//   An *allocation* settles part of one origin with part of one credit.
//   open amount of a line = its amount − everything allocated against it.
//
// Everything here works on plain rows, so it is independent of SQLite and unit-testable.

export type Side = 'DEBIT' | 'CREDIT'

export const originSide = (kind: ControlKind): Side => (kind === 'AR' ? 'DEBIT' : 'CREDIT')

export type SubLine = {
  id: string
  entryId: string
  entryNumber: string
  date: string
  reference: string | null
  description: string
  isPosted: boolean
  type: Side
  amount: number
  dueDate: string | null
  partyId: string | null
  partyName: string | null
}

export type Allocation = { id: string; originLineId: string; settlingLineId: string; amount: number }

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
// Amounts below half a cent are floating-point dust, not money.
export const EPS = 0.005

export const BUCKETS = ['current', 'd1_30', 'd31_60', 'd61_90', 'd90plus'] as const
export type AgingBucket = (typeof BUCKETS)[number]

/** Whole days from `from` to `to` (both YYYY-MM-DD); negative if `to` is earlier. */
export function diffDays(to: string, from: string): number {
  const t = to.split('-').map(Number)
  const f = from.split('-').map(Number)
  return Math.round((Date.UTC(t[0], t[1] - 1, t[2]) - Date.UTC(f[0], f[1] - 1, f[2])) / 86_400_000)
}

/** Bucket by days past due: not yet due (or due today) → current, then 1–30, 31–60, 61–90, 90+. */
export function bucketOf(daysPastDue: number): AgingBucket {
  if (daysPastDue <= 0) return 'current'
  if (daysPastDue <= 30) return 'd1_30'
  if (daysPastDue <= 60) return 'd31_60'
  if (daysPastDue <= 90) return 'd61_90'
  return 'd90plus'
}

export type OpenOrigin = SubLine & { allocated: number; open: number; daysPastDue: number; bucket: AgingBucket }
export type OpenCredit = SubLine & { allocated: number; open: number }

/**
 * Open invoices and unapplied credits as of a date.
 *
 * Only lines dated on or before `asOf` take part, and an allocation counts only when *both* of
 * its lines do. That makes the as-of view self-consistent: every counted allocation reduces an
 * origin and a credit by the same amount, so
 *     Σ open origins − Σ open credits  ==  Σ origin amounts − Σ credit amounts
 * i.e. the sub-ledger always ties to the control account's balance on that date.
 *
 * `lines` must all belong to control accounts of the same `kind`.
 */
export function computeOpenItems(lines: SubLine[], allocations: Allocation[], kind: ControlKind, asOf: string) {
  const inScope = new Map<string, SubLine>()
  for (const l of lines) if (l.date <= asOf) inScope.set(l.id, l)

  const allocated = new Map<string, number>()
  for (const a of allocations) {
    if (!inScope.has(a.originLineId) || !inScope.has(a.settlingLineId)) continue
    allocated.set(a.originLineId, (allocated.get(a.originLineId) ?? 0) + a.amount)
    allocated.set(a.settlingLineId, (allocated.get(a.settlingLineId) ?? 0) + a.amount)
  }

  const side = originSide(kind)
  const origins: OpenOrigin[] = []
  const credits: OpenCredit[] = []
  for (const l of inScope.values()) {
    const done = allocated.get(l.id) ?? 0
    const open = round2(l.amount - done)
    if (open <= EPS) continue
    if (l.type === side) {
      const daysPastDue = diffDays(asOf, l.dueDate ?? l.date)
      origins.push({ ...l, allocated: round2(done), open, daysPastDue, bucket: bucketOf(daysPastDue) })
    } else {
      credits.push({ ...l, allocated: round2(done), open })
    }
  }
  return { origins, credits }
}

export type AgingRow = {
  kind: 'invoice' | 'credit'
  lineId: string
  partyId: string | null
  /** null = lines nobody has assigned a customer/vendor to yet. */
  party: string | null
  entryNumber: string
  reference: string | null
  date: string
  dueDate: string | null
  daysPastDue: number
  /** Original amount of the line. */
  amount: number
  /** Still open; positive for invoices, negative for unapplied credits. */
  open: number
  buckets: Record<AgingBucket, number>
  /** Unapplied credit shown as a negative number in its own column. */
  unapplied: number
}

export type AgingTotals = Record<AgingBucket, number> & { unapplied: number; total: number }

export type AgingReport = { kind: ControlKind; asOf: string; rows: AgingRow[]; totals: AgingTotals }

const emptyBuckets = (): Record<AgingBucket, number> => ({ current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 })

export function buildAgingReport(
  open: { origins: OpenOrigin[]; credits: OpenCredit[] },
  kind: ControlKind,
  asOf: string,
): AgingReport {
  const rows: AgingRow[] = [
    ...open.origins.map((o): AgingRow => ({
      kind: 'invoice', lineId: o.id, partyId: o.partyId, party: o.partyName,
      entryNumber: o.entryNumber, reference: o.reference, date: o.date, dueDate: o.dueDate ?? o.date,
      daysPastDue: o.daysPastDue, amount: o.amount, open: o.open,
      buckets: { ...emptyBuckets(), [o.bucket]: o.open }, unapplied: 0,
    })),
    ...open.credits.map((c): AgingRow => ({
      kind: 'credit', lineId: c.id, partyId: c.partyId, party: c.partyName,
      entryNumber: c.entryNumber, reference: c.reference, date: c.date, dueDate: null,
      daysPastDue: 0, amount: c.amount, open: -c.open,
      buckets: emptyBuckets(), unapplied: -c.open,
    })),
  ]

  // Named parties alphabetically, "no party" last; within a party invoices (by due date)
  // before credits.
  rows.sort((a, b) => {
    if ((a.party === null) !== (b.party === null)) return a.party === null ? 1 : -1
    const byParty = (a.party ?? '').localeCompare(b.party ?? '', 'id', { sensitivity: 'base' })
    if (byParty !== 0) return byParty
    if (a.kind !== b.kind) return a.kind === 'invoice' ? -1 : 1
    return (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || a.entryNumber.localeCompare(b.entryNumber)
  })

  const totals: AgingTotals = { ...emptyBuckets(), unapplied: 0, total: 0 }
  for (const r of rows) {
    for (const b of BUCKETS) totals[b] = round2(totals[b] + r.buckets[b])
    totals.unapplied = round2(totals.unapplied + r.unapplied)
  }
  totals.total = round2(BUCKETS.reduce((s, b) => s + totals[b], 0) + totals.unapplied)
  return { kind, asOf, rows, totals }
}

/** Amount still unallocated on one line, given every allocation that touches it. */
export function remainingOf(line: Pick<SubLine, 'id' | 'amount'>, allocations: Allocation[]): number {
  let used = 0
  for (const a of allocations) if (a.originLineId === line.id || a.settlingLineId === line.id) used += a.amount
  return round2(line.amount - used)
}

/**
 * Suggested split of a credit across open invoices: oldest due date first (then oldest
 * invoice date, then entry number), each invoice up to what is still open on it, until the
 * credit is used up.
 */
export function autoAllocate(
  creditOpen: number,
  origins: { id: string; date: string; dueDate: string | null; entryNumber: string; open: number }[],
): { originLineId: string; amount: number }[] {
  const sorted = [...origins].sort((a, b) =>
    (a.dueDate ?? a.date).localeCompare(b.dueDate ?? b.date) ||
    a.date.localeCompare(b.date) || a.entryNumber.localeCompare(b.entryNumber))
  const out: { originLineId: string; amount: number }[] = []
  let left = round2(creditOpen)
  for (const o of sorted) {
    if (left <= EPS) break
    const amount = round2(Math.min(left, o.open))
    if (amount <= EPS) continue
    out.push({ originLineId: o.id, amount })
    left = round2(left - amount)
  }
  return out
}

export type AllocLine = SubLine & { companyId: string; kind: ControlKind | null }

export type AllocationProblem =
  | 'amount' | 'self' | 'company' | 'kind' | 'side' | 'party_missing' | 'party_mismatch'
  | 'not_posted' | 'exceeds_origin' | 'exceeds_credit'

/**
 * Whether `amount` may be allocated from `credit` to `origin`. `originRemaining` and
 * `creditRemaining` must already include allocations made earlier in the same batch.
 * Returns null when it is fine.
 */
export function checkAllocation(
  origin: AllocLine, credit: AllocLine, amount: number, originRemaining: number, creditRemaining: number,
): AllocationProblem | null {
  if (!Number.isFinite(amount) || round2(amount) <= EPS) return 'amount'
  if (origin.id === credit.id) return 'self'
  if (origin.companyId !== credit.companyId) return 'company'
  if (!origin.kind || origin.kind !== credit.kind) return 'kind'
  if (origin.type !== originSide(origin.kind) || credit.type === origin.type) return 'side'
  if (!origin.partyId || !credit.partyId) return 'party_missing'
  if (origin.partyId !== credit.partyId) return 'party_mismatch'
  if (!origin.isPosted || !credit.isPosted) return 'not_posted'
  if (round2(amount) > originRemaining + EPS) return 'exceeds_origin'
  if (round2(amount) > creditRemaining + EPS) return 'exceeds_credit'
  return null
}
