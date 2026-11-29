// Dates on which a recurring journal falls due. Pure (no SQLite / Electron) so it can be
// unit-tested; every date is a plain YYYY-MM-DD string and all arithmetic is in UTC, so the
// machine's time zone can never move an occurrence by a day.
//
// Occurrences are ANCHORED to the start date rather than chained from the previous one:
// a monthly journal starting on 31 January falls on 31 Jan, 28 Feb (29 in a leap year), 31 Mar,
// 30 Apr … — not on the 28th forever after the first short month.

export const FREQUENCIES = ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'] as const
export type Frequency = (typeof FREQUENCIES)[number]

export type Schedule = {
  frequency: Frequency
  /** Every N periods (every 2 months, every 3 weeks …). */
  interval: number
  startDate: string
  endDate: string | null
}

const MONTHS_PER_STEP: Record<Exclude<Frequency, 'WEEKLY'>, number> = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 }

const pad = (n: number) => String(n).padStart(2, '0')
const parse = (iso: string) => iso.split('-').map(Number) as [number, number, number]
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

/** The k-th occurrence (k = 0 is the start date itself). */
export function occurrenceAt(s: Schedule, k: number): string {
  const [y, m, d] = parse(s.startDate)
  if (s.frequency === 'WEEKLY') {
    return new Date(Date.UTC(y, m - 1, d + 7 * s.interval * k)).toISOString().slice(0, 10)
  }
  const totalMonths = (m - 1) + MONTHS_PER_STEP[s.frequency] * s.interval * k
  const year = y + Math.floor(totalMonths / 12)
  const month = (totalMonths % 12) + 1
  return `${year}-${pad(month)}-${pad(Math.min(d, daysInMonth(year, month)))}`
}

export function isValidSchedule(s: Schedule): boolean {
  return (FREQUENCIES as readonly string[]).includes(s.frequency)
    && Number.isInteger(s.interval) && s.interval >= 1 && s.interval <= 60
    && /^\d{4}-\d{2}-\d{2}$/.test(s.startDate) && s.startDate >= '1990-01-01'
    && (s.endDate === null || (/^\d{4}-\d{2}-\d{2}$/.test(s.endDate) && s.endDate >= s.startDate))
}

/** Every occurrence on or before `upTo` (and the end date, if any), oldest first. */
export function occurrencesUpTo(s: Schedule, upTo: string, cap = 1000): string[] {
  const limit = s.endDate !== null && s.endDate < upTo ? s.endDate : upTo
  const out: string[] = []
  for (let k = 0; k < cap; k++) {
    const d = occurrenceAt(s, k)
    if (d > limit) break
    out.push(d)
  }
  return out
}

/** The first occurrence on or after `date`, or null once the schedule has ended. */
export function firstOccurrenceOnOrAfter(s: Schedule, date: string, cap = 20000): string | null {
  for (let k = 0; k < cap; k++) {
    const d = occurrenceAt(s, k)
    if (s.endDate !== null && d > s.endDate) return null
    if (d >= date) return d
  }
  return null
}

/** Occurrences that have fallen due by `today` and were not handled yet, oldest first. */
export function pendingOccurrences(s: Schedule, handled: ReadonlySet<string>, today: string): string[] {
  return occurrencesUpTo(s, today).filter(d => !handled.has(d))
}

/** Human-readable schedule, e.g. "Setiap bulan tanggal 31" — Indonesian first, English second. */
export function describeSchedule(s: Schedule): { id: string; en: string } {
  const [, , d] = parse(s.startDate)
  const n = s.interval
  switch (s.frequency) {
    case 'WEEKLY':
      return { id: n === 1 ? 'Setiap minggu' : `Setiap ${n} minggu`, en: n === 1 ? 'Every week' : `Every ${n} weeks` }
    case 'MONTHLY':
      return { id: `${n === 1 ? 'Setiap bulan' : `Setiap ${n} bulan`} tanggal ${d}`, en: `${n === 1 ? 'Every month' : `Every ${n} months`} on day ${d}` }
    case 'QUARTERLY':
      return { id: `${n === 1 ? 'Setiap kuartal' : `Setiap ${n} kuartal`} tanggal ${d}`, en: `${n === 1 ? 'Every quarter' : `Every ${n} quarters`} on day ${d}` }
    case 'YEARLY':
      return { id: n === 1 ? `Setiap tahun (${d}/${parse(s.startDate)[1]})` : `Setiap ${n} tahun`, en: n === 1 ? `Every year (${parse(s.startDate)[1]}/${d})` : `Every ${n} years` }
  }
}
