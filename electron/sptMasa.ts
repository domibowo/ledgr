// The monthly PPh 21 return (SPT Masa) workpaper: when the tax is due, and which deposits settled which month.
// Pure (no database).
//
// Coretax builds the SPT Masa from the bukti potong (BPMP / A1 …) issued in the month, so there is nothing to
// import: this is what to check before preparing it there — the tax per payroll against the slips issued and the
// deposits made. The deadlines are the general rules: the return within 20 days after the tax period (the 20th of
// the month after), and the deposit by the 15th of the month after since PMK 81/2024 took effect on 1 January 2025
// (it was the 10th before). The articles read for this (DDTC, 2024 and 2026) do not say what happens on a weekend or
// holiday, so the dates are not shifted here.

/** PMK 81/2024 (in force from 1 January 2025) moved the deposit of PPh 4(2), 15, 21, 22, 23, 25 and 26 from the 10th to the 15th. */
export const DEPOSIT_DAY = 15
const LEGACY_DEPOSIT_DAY = 10
/** Tax periods whose deposit falls due from January 2025 on follow the new rule; older ones kept the 10th. */
const FIRST_MASA_ON_NEW_RULE = '2024-12'
export const REPORT_DAY = 20

const pad = (n: number) => String(n).padStart(2, '0')

/** `YYYY-MM` + n months. */
export function addMonths(masa: string, n: number): string {
  const [y, m] = masa.split('-').map(Number)
  const t = y * 12 + (m - 1) + n
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`
}

export function dueDates(masa: string): { deposit: string; report: string } {
  const next = addMonths(masa, 1)
  const day = masa >= FIRST_MASA_ON_NEW_RULE ? DEPOSIT_DAY : LEGACY_DEPOSIT_DAY
  return { deposit: `${next}-${pad(day)}`, report: `${next}-${pad(REPORT_DAY)}` }
}

export type Obligation = { masa: string; amount: number }
export type Deposit = { id: string; date: string; amount: number; entryNumber?: string | null }

export type MasaSettlement = {
  masa: string
  due: number
  paid: number
  outstanding: number
  /** Date of the deposit that completed (or last touched) this masa. */
  lastPaymentDate: string | null
  chunks: { depositId: string; date: string; amount: number }[]
}

/**
 * Settles the oldest tax period first with the deposits in date order (the same first-in-first-out view the
 * receivable/payable sub-ledger uses). A deposit larger than everything owed leaves `credit`.
 */
export function allocateDeposits(obligations: Obligation[], deposits: Deposit[]): { settlements: MasaSettlement[]; credit: number } {
  const queue = [...deposits].filter(d => d.amount > 0).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)).map(d => ({ ...d, left: d.amount }))
  const settlements = [...obligations].sort((a, b) => a.masa.localeCompare(b.masa)).map((o): MasaSettlement => {
    const s: MasaSettlement = { masa: o.masa, due: o.amount, paid: 0, outstanding: o.amount, lastPaymentDate: null, chunks: [] }
    for (const d of queue) {
      if (s.outstanding <= 0.005) break
      if (d.left <= 0.005) continue
      const use = Math.min(d.left, s.outstanding)
      d.left -= use; s.paid += use; s.outstanding -= use
      s.lastPaymentDate = d.date
      s.chunks.push({ depositId: d.id, date: d.date, amount: use })
    }
    s.paid = Math.round(s.paid * 100) / 100
    s.outstanding = Math.max(0, Math.round(s.outstanding * 100) / 100)
    return s
  })
  return { settlements, credit: Math.round(queue.reduce((t, d) => t + d.left, 0) * 100) / 100 }
}

export type DepositStatus = 'NOTHING_DUE' | 'PAID_ON_TIME' | 'PAID_LATE' | 'OPEN' | 'OVERDUE'

export function depositStatus(s: { due: number; outstanding: number; lastPaymentDate: string | null }, masa: string, today: string): DepositStatus {
  if (s.due <= 0) return 'NOTHING_DUE'
  const { deposit } = dueDates(masa)
  if (s.outstanding > 0) return today > deposit ? 'OVERDUE' : 'OPEN'
  return s.lastPaymentDate && s.lastPaymentDate > deposit ? 'PAID_LATE' : 'PAID_ON_TIME'
}

/** Splits an amount over keys in proportion to their weights, to the cent; the rounding drift goes to the largest share. */
export function splitProportionally<K>(amount: number, weights: { key: K; weight: number }[]): { key: K; amount: number }[] {
  const total = weights.reduce((t, w) => t + w.weight, 0)
  if (!(total > 0)) throw new Error('Tidak ada bobot untuk membagi jumlah.')
  const parts = weights.map(w => ({ key: w.key, amount: Math.round(amount * w.weight / total * 100) / 100 }))
  const drift = Math.round((amount - parts.reduce((t, p) => t + p.amount, 0)) * 100) / 100
  const largest = parts.reduce((best, p, i) => (p.amount > parts[best].amount ? i : best), 0)
  parts[largest].amount = Math.round((parts[largest].amount + drift) * 100) / 100
  return parts
}
