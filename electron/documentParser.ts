// Pure text → structured fields parser for Indonesian business documents
// (faktur pajak, invoice, struk). No Electron / Node imports on purpose so it stays
// easy to test and reason about: it only ever sees an array of text lines.
//
// Philosophy: every field is best-effort and may come back null. A wrong guess in an
// accounting app is worse than an empty field, so we only fill a value when a
// recognisable keyword anchors it, and report `warnings` (machine codes, translated
// in the UI) whenever the numbers don't add up. The UI always lets the user review
// and edit before anything is saved.

import { addDays } from './subledger'

export type DocumentKind = 'faktur_pajak' | 'invoice' | 'receipt' | 'unknown'

export interface Party {
  name: string | null
  npwp: string | null
}

export type ParseWarning =
  | 'date_not_found'
  | 'total_not_found'
  | 'total_computed'
  | 'amounts_mismatch'

export interface ParsedDocument {
  kind: DocumentKind
  date: string | null // ISO yyyy-mm-dd
  /** Payment due date (ISO), from a "Jatuh Tempo" line or "Net 30"-style terms; null if none. */
  dueDate: string | null
  number: string | null
  seller: Party
  buyer: Party
  subtotal: number | null // before PPN (DPP / subtotal)
  ppn: number | null
  total: number | null
  warnings: ParseWarning[]
}

// ── Numbers ────────────────────────────────────────────────────────────────

// Handles Indonesian ("1.250.000,50"), English ("1,250,000.50") and plain ("1250000").
// A lone separator followed by exactly 3 digits is read as a thousands separator
// ("1.250" → 1250), which is the Indonesian convention.
export function parseAmountToken(raw: string): number | null {
  let s = raw.replace(/[^\d.,-]/g, '')
  if (!s) return null
  const neg = s.startsWith('-')
  s = s.replace(/-/g, '')
  if (!/\d/.test(s)) return null

  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  let intPart = s
  let frac = ''

  if (lastDot >= 0 && lastComma >= 0) {
    const decIdx = Math.max(lastDot, lastComma)
    intPart = s.slice(0, decIdx)
    frac = s.slice(decIdx + 1)
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ','
    const parts = s.split(sep)
    const last = parts[parts.length - 1]
    if (parts.length > 2 || last.length === 3) {
      intPart = parts.join('')
    } else {
      intPart = parts[0]
      frac = last
    }
  }

  intPart = intPart.replace(/[.,]/g, '')
  const n = Number(intPart + (frac ? `.${frac}` : ''))
  if (!Number.isFinite(n)) return null
  return neg ? -n : n
}

// Amounts found on a line, left to right. Percentages are skipped, and a bare
// integer below 1000 (quantities, line numbers) is ignored — real money in these
// documents either has separators/decimals or is at least four digits.
function amountsOnLine(line: string): number[] {
  const out: number[] = []
  const re = /\d[\d.,]*/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line)) !== null) {
    const tok = m[0].replace(/[.,]+$/, '')
    const after = line.slice(m.index + m[0].length).trimStart()
    if (after.startsWith('%')) continue
    const hasSep = /[.,]/.test(tok)
    const n = parseAmountToken(tok)
    if (n === null) continue
    if (!hasSep && Math.abs(n) < 1000) continue
    out.push(n)
  }
  return out
}

const AMOUNT_ONLY_LINE = /^\W*(?:rp\.?)?\s*-?\d[\d.,]*\W*$/i

// Finds the amount belonging to the first line matching one of `patterns` (tried in
// priority order). Value is the right-most amount on that line; if the line holds
// none, a directly following amount-only line is accepted (label/value on separate
// rows in some PDFs).
function findAmount(lines: string[], patterns: RegExp[], exclude?: RegExp): number | null {
  for (const pattern of patterns) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (!pattern.test(line)) continue
      if (exclude && exclude.test(line)) continue
      const here = amountsOnLine(line)
      if (here.length > 0) return here[here.length - 1]
      const next = lines[i + 1]
      if (next !== undefined && AMOUNT_ONLY_LINE.test(next)) {
        const n = amountsOnLine(next)
        if (n.length > 0) return n[0]
      }
    }
  }
  return null
}

// ── Dates ──────────────────────────────────────────────────────────────────

const MONTHS: Record<string, number> = {
  januari: 1, jan: 1, january: 1,
  februari: 2, pebruari: 2, feb: 2, february: 2,
  maret: 3, mar: 3, march: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6, june: 6,
  juli: 7, jul: 7, july: 7,
  agustus: 8, agu: 8, agt: 8, agst: 8, aug: 8, august: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, oct: 10, october: 10,
  november: 11, nopember: 11, nov: 11,
  desember: 12, des: 12, dec: 12, december: 12,
}

function toIso(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  // Rejects overflow such as 31 Feb.
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function findDatesInLine(line: string): string[] {
  const found: { idx: number; iso: string }[] = []
  let m: RegExpExecArray | null

  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/g
  while ((m = iso.exec(line)) !== null) {
    const v = toIso(+m[1], +m[2], +m[3])
    if (v) found.push({ idx: m.index, iso: v })
  }

  const numeric = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/g
  while ((m = numeric.exec(line)) !== null) {
    const a = +m[1]
    const b = +m[2]
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3]
    // Indonesian convention is dd/mm/yyyy; fall back to mm/dd only when dd/mm is impossible.
    const v = toIso(year, b, a) ?? toIso(year, a, b)
    if (v) found.push({ idx: m.index, iso: v })
  }

  const dayMonthName = /\b(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/g
  while ((m = dayMonthName.exec(line)) !== null) {
    const mon = MONTHS[m[2].toLowerCase()]
    if (!mon) continue
    const v = toIso(+m[3], mon, +m[1])
    if (v) found.push({ idx: m.index, iso: v })
  }

  const monthNameDay = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/g
  while ((m = monthNameDay.exec(line)) !== null) {
    const mon = MONTHS[m[1].toLowerCase()]
    if (!mon) continue
    const v = toIso(+m[3], mon, +m[2])
    if (v) found.push({ idx: m.index, iso: v })
  }

  return found.sort((a, b) => a.idx - b.idx).map(f => f.iso)
}

const DUE_DATE_LINE = /jatuh\s*tempo|due\s*date|batas\s*(?:waktu|pembayaran)|payment\s*due|berlaku\s*s\.?d/i
const DATE_LABEL_LINE = /\b(tanggal|tgl\.?|date|dated)\b/i

function findDate(lines: string[]): string | null {
  // 1) a date on a line labelled "Tanggal"/"Date" (and not a due-date line)
  for (const line of lines) {
    if (DUE_DATE_LINE.test(line) || !DATE_LABEL_LINE.test(line)) continue
    const d = findDatesInLine(line)
    if (d.length > 0) return d[0]
  }
  // 2) first date anywhere that isn't a due date (e.g. "Jakarta, 15 Januari 2025")
  for (const line of lines) {
    if (DUE_DATE_LINE.test(line)) continue
    const d = findDatesInLine(line)
    if (d.length > 0) return d[0]
  }
  return null
}

// ── Due date ────────────────────────────────────────────────────────────────

const PAYMENT_DUE_LINE = /jatuh\s*tempo|due\s*date|payment\s*due|batas\s*(?:waktu\s*)?pembayaran|pay\s*by/i
// Relative terms. A unit ("hari"/"days") or the "net" keyword is required: a bare
// "Termin" is also a column heading on every faktur pajak ("… / Uang Muka / Termin"),
// and must not be read as terms.
const RELATIVE_TERMS = [
  /(?:termin(?:\s*pembayaran)?|terms?(?:\s*of\s*payment)?|payment\s*terms?|jatuh\s*tempo|tempo)\s*[:-]?\s*(\d{1,3})\s*(?:hari|days?)\b/i,
  /\bnet\s*[:-]?\s*(\d{1,3})\b/i,
]

function findDueDate(lines: string[], docDate: string | null): string | null {
  const accept = (d: string | undefined) => (d && (docDate === null || d >= docDate) ? d : null)

  // 1) an explicit date on (or directly after) a "Jatuh Tempo"-style label
  for (let i = 0; i < lines.length; i++) {
    if (!PAYMENT_DUE_LINE.test(lines[i])) continue
    const here = accept(findDatesInLine(lines[i])[0])
    if (here) return here
    const next = lines[i + 1]
    if (next !== undefined && next.length <= 30) {
      const n = accept(findDatesInLine(next)[0])
      if (n) return n
    }
  }
  // 2) "Net 30" / "Termin 14 hari" relative to the document date
  if (docDate !== null) {
    for (const line of lines) {
      for (const re of RELATIVE_TERMS) {
        const m = re.exec(line)
        if (!m) continue
        const days = +m[1]
        if (days >= 0 && days <= 365) return addDays(docDate, days)
      }
    }
  }
  return null
}

// ── Document number ────────────────────────────────────────────────────────

const FAKTUR_SERIAL = /\b\d{3}[.-]\d{3}[.-]\d{2}[.-]\d{8}\b/
const NUMBER_LABEL =
  /(?:no(?:mor)?\.?\s*(?:invoice|faktur|inv|tagihan|nota|struk|bukti|kwitansi|dokumen)|invoice\s*(?:no\.?|number|#)|inv\.?\s*(?:no\.?|#)|receipt\s*(?:no\.?|#)|nota\s*no\.?)\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9\-/_.]{2,})/i

function findNumber(lines: string[], kind: DocumentKind): string | null {
  if (kind === 'faktur_pajak') {
    for (const line of lines) {
      const m = FAKTUR_SERIAL.exec(line)
      if (m) return m[0]
    }
  }
  for (const line of lines) {
    const m = NUMBER_LABEL.exec(line)
    if (m) return m[1].replace(/[.,]+$/, '')
  }
  return null
}

// ── Parties ────────────────────────────────────────────────────────────────

function readFakturParty(lines: string[], start: number, end: number): Party {
  let name: string | null = null
  let npwp: string | null = null
  if (start < 0) return { name, npwp }
  for (let i = start; i < end && i < lines.length; i++) {
    if (name === null) {
      const m = /^\s*nama\s*:?\s*(.+)$/i.exec(lines[i])
      if (m) name = m[1].trim()
    }
    if (npwp === null) {
      const m = /npwp\s*:?\s*([\d.-]{15,})/i.exec(lines[i])
      if (m) npwp = m[1].trim()
    }
  }
  return { name, npwp }
}

function parseFakturParties(lines: string[]): { seller: Party; buyer: Party } {
  const sellerIdx = lines.findIndex(l => /pengusaha\s*kena\s*pajak/i.test(l))
  const buyerIdx = lines.findIndex(l => /pembeli\s*barang|penerima\s*jasa/i.test(l))
  const sellerEnd = buyerIdx > sellerIdx ? buyerIdx : lines.length
  return {
    seller: readFakturParty(lines, sellerIdx, sellerEnd),
    buyer: readFakturParty(lines, buyerIdx, lines.length),
  }
}

const NOT_A_VENDOR_LINE =
  /^(invoice|tax\s*invoice|faktur|nota|kwitansi|receipt|struk|tagihan|bukti|surat|page|halaman|jl\.?|jalan|telp|tel\.?|phone|email|www|http)\b/i

// The issuer is almost always the first "name-like" line of an invoice/receipt.
function guessVendor(lines: string[]): string | null {
  for (const line of lines.slice(0, 8)) {
    const text = line.trim()
    if (text.length < 3 || text.length > 70) continue
    if (NOT_A_VENDOR_LINE.test(text)) continue
    if ((text.match(/[A-Za-z]/g) ?? []).length < 3) continue
    if (findDatesInLine(text).length > 0) continue
    if (/[:@]/.test(text)) continue
    return text
  }
  return null
}

function findBillTo(lines: string[]): string | null {
  for (const line of lines) {
    const m =
      /^\s*(?:kepada|bill(?:ed)?\s*to|customer|pelanggan|ditagihkan\s*kepada|pembeli)\s*[:-]\s*(.+)$/i.exec(line)
    if (m) return m[1].trim()
  }
  return null
}

// ── Kind ───────────────────────────────────────────────────────────────────

function detectKind(text: string): DocumentKind {
  if (/faktur\s*pajak/i.test(text) && /dasar\s*pengenaan\s*pajak|nomor\s*seri\s*faktur/i.test(text)) {
    return 'faktur_pajak'
  }
  if (/\b(invoice|faktur|tagihan)\b/i.test(text)) return 'invoice'
  if (/\b(struk|kasir|cashier|receipt|tunai|kembali|terima\s*kasih)\b/i.test(text)) return 'receipt'
  return 'unknown'
}

// ── Amount fields ──────────────────────────────────────────────────────────

const TOTAL_PRIORITY = [
  /grand\s*total|total\s*(?:tagihan|bayar|pembayaran|invoice|akhir|keseluruhan|belanja)|jumlah\s*(?:tagihan|bayar|pembayaran|akhir)|amount\s*due|total\s*due|balance\s*due|jumlah\s*yang\s*harus\s*dibayar/i,
  /^\s*(?:total|jumlah)\b/i,
]
const TOTAL_EXCLUDE = /qty|quantity|item|barang|diskon|discount|potongan|ppn|pajak|dpp|pph|tax|vat|kembali|change/i

const PPN_PATTERNS = [
  /jumlah\s*ppn|total\s*ppn/i,
  /\bppn\b.*\d|\b(?:vat|tax)\b.*\d/i,
  /pajak\s*pertambahan\s*nilai/i,
]
const PPN_EXCLUDE = /ppnbm|ppn\s*bm|barang\s*mewah|dasar\s*pengenaan|\bdpp\b|npwp|tax\s*id|nomor|no\./i

function findSubtotal(lines: string[], kind: DocumentKind): number | null {
  if (kind === 'faktur_pajak') {
    const hargaJual = findAmount(lines, [/harga\s*jual\s*\/\s*penggantian/i], /\(rp\)/i)
    const potongan = findAmount(lines, [/dikurangi\s*potongan\s*harga/i])
    // Under the "DPP nilai lain" scheme the DPP is 11/12 of the price, so the price
    // after discount (not the DPP) is what the buyer actually owes before PPN.
    const hasNilaiLain = lines.some(l => /nilai\s*lain/i.test(l))
    if (hasNilaiLain && hargaJual !== null) return hargaJual - (potongan ?? 0)
    const dpp = findAmount(lines, [/dasar\s*pengenaan\s*pajak/i, /\bdpp\b/i])
    if (dpp !== null) return dpp
    if (hargaJual !== null) return hargaJual - (potongan ?? 0)
    return null
  }
  return findAmount(lines, [/sub\s*-?\s*total/i, /jumlah\s*sebelum|sebelum\s*(?:ppn|pajak)/i], /grand/i)
}

// ── Entry point ────────────────────────────────────────────────────────────

export function parseDocumentText(lines: string[]): ParsedDocument {
  const clean = lines.map(l => l.trim()).filter(l => l.length > 0)
  const text = clean.join('\n')
  const kind = detectKind(text)
  const warnings: ParseWarning[] = []

  const date = findDate(clean)
  if (date === null) warnings.push('date_not_found')

  let seller: Party = { name: null, npwp: null }
  let buyer: Party = { name: null, npwp: null }
  if (kind === 'faktur_pajak') {
    const parties = parseFakturParties(clean)
    seller = parties.seller
    buyer = parties.buyer
  } else if (kind === 'invoice' || kind === 'receipt') {
    seller = { name: guessVendor(clean), npwp: null }
    buyer = { name: findBillTo(clean), npwp: null }
  }

  let total = findAmount(clean, TOTAL_PRIORITY, TOTAL_EXCLUDE)
  let subtotal = findSubtotal(clean, kind)
  const ppn = findAmount(clean, PPN_PATTERNS, PPN_EXCLUDE)
  const explicitSubtotal = subtotal !== null

  if (total === null && subtotal !== null) {
    total = subtotal + (ppn ?? 0)
    warnings.push('total_computed')
  }
  if (total === null) warnings.push('total_not_found')
  if (subtotal === null && total !== null) subtotal = total - (ppn ?? 0)

  if (explicitSubtotal && total !== null && ppn !== null && Math.abs((subtotal ?? 0) + ppn - total) > 1) {
    warnings.push('amounts_mismatch')
  }

  return {
    kind,
    date,
    dueDate: findDueDate(clean, date),
    number: findNumber(clean, kind),
    seller,
    buyer,
    subtotal,
    ppn,
    total,
    warnings,
  }
}
