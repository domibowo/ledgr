// Dates arrive from spreadsheets in several shapes, and the importer used to pass them on
// verbatim as the journal date. Reports compare dates as ISO text (YYYY-MM-DD), so anything
// else silently drops the entry out of every period:
//   * a real Excel date cell, and even date-looking text in a CSV, comes through the
//     spreadsheet library as a serial number such as 45698.29166…
//   * Indonesian files typically use dd/mm/yyyy.
// This turns what it can recognise into ISO and leaves everything else untouched so the
// preview can flag it for the user to correct.

const MONTHS: Record<string, number> = {
  januari: 1, jan: 1, january: 1, februari: 2, pebruari: 2, feb: 2, february: 2, maret: 3, mar: 3, march: 3,
  april: 4, apr: 4, mei: 5, may: 5, juni: 6, jun: 6, june: 6, juli: 7, jul: 7, july: 7,
  agustus: 8, agu: 8, agt: 8, aug: 8, august: 8, september: 9, sep: 9, sept: 9, oktober: 10, okt: 10, oct: 10, october: 10,
  november: 11, nopember: 11, nov: 11, desember: 12, des: 12, dec: 12, december: 12,
}

const pad = (n: number) => String(n).padStart(2, '0')

function iso(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

// Excel counts days from 1899-12-30 (the 1900 leap-year bug is already folded into that
// epoch for any date after Feb 1900). The fraction is a time of day — and for date text parsed
// by the library it is merely the machine's UTC offset — so it is dropped, never rounded.
const EXCEL_EPOCH = Date.UTC(1899, 11, 30)
const SERIAL_MIN = 25569 // 1970-01-01
const SERIAL_MAX = 73415 // 2100-12-31

export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < SERIAL_MIN || serial > SERIAL_MAX) return null
  const dt = new Date(EXCEL_EPOCH + Math.floor(serial) * 86_400_000)
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

/** ISO date for any recognisable date value; otherwise the trimmed input, unchanged. */
export function normalizeImportDate(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return excelSerialToIso(value) ?? String(value)

  const s = String(value).trim()
  if (!s) return ''

  // A serial that was stringified.
  if (/^\d{5}(\.\d+)?$/.test(s)) return excelSerialToIso(parseFloat(s)) ?? s

  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(s)
  if (m) return iso(+m[1], +m[2], +m[3]) ?? s

  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(s)
  if (m) {
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3]
    // Indonesian convention is dd/mm/yyyy; mm/dd only when dd/mm is impossible.
    return iso(year, +m[2], +m[1]) ?? iso(year, +m[1], +m[2]) ?? s
  }

  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s)
  if (m && MONTHS[m[2].toLowerCase()]) return iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]) ?? s

  return s
}

export const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)) !== null
