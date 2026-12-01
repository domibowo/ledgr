// Fills DJP's official "BPPU Excel to XML" workbook (Bukti Pemotongan PPh Unifikasi) with the PPh the
// company withheld, so it can be converted and imported into Coretax.
//
// Why the official workbook and not our own XML: Coretax validates the file against DJP's current
// layout, and DJP revises that layout (the converter is versioned). The workbook carries the layout and
// the reference lists (REF sheet) itself, so the user always works with the version they downloaded; we
// only fill rows. The workbook's XML mapping, validations and styles are left untouched, which is why
// the sheet is patched at the XML level instead of being re-saved through a spreadsheet library (that
// would silently drop the XML map Excel needs to export the file).
//
// Verified against "BPPU Excel to XML v.3" (pajak.go.id, page dated 20 Nov 2026). Any other layout is
// refused rather than guessed.
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { assertTemplate, fillTemplate, type FilledCell, type TemplateLayout } from './excelTemplate'

export const BPPU_HEADERS = [
  'Masa Pajak', 'Tahun Pajak', 'NPWP', 'ID TKU Penerima Penghasilan', 'Fasilitas', 'Kode Objek Pajak', 'DPP', 'Tarif',
  'Jenis Dok. Referensi', 'Nomor Dok. Referensi', 'Tanggal Dok. Referensi', 'ID TKU Pemotong', 'Opsi Pembayaran (IP)',
  'Nomor SP2D (IP)', 'Tanggal Pemotongan',
] as const

const DEFAULT_DOC_TYPE = 'CommercialInvoice'
const HEAD_OFFICE_SUFFIX = '000000'

// ── Identity numbers ─────────────────────────────────────────────────────────

/** 16-digit tax identity: an NIK as is, or an old 15-digit NPWP with the leading 0 DJP adds. */
export function toTin16(raw: string | null | undefined): string | null {
  const d = (raw ?? '').replace(/\D/g, '')
  if (d.length === 16) return d
  if (d.length === 15) return '0' + d
  return null
}

/** ID TKU (NITKU): the 16-digit identity plus a 6-digit location code; 000000 is the head office. */
export const headOfficeTku = (tin16: string) => tin16 + HEAD_OFFICE_SUFFIX

// ── Reference data read from the workbook's REF sheet ────────────────────────

export type RefData = {
  /** Tax object code -> name and the rate Coretax expects for it. */
  codes: Map<string, { name: string; rate: number }>
  docTypes: Set<string>
}

/** Reads the code list (A: code, B: name, C: rate) and the reference-document types (F, below its header) from REF. */
export async function readBppuRef(template: Buffer): Promise<RefData> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(template as unknown as ArrayBuffer)
  const ws = wb.getWorksheet('REF')
  if (!ws) throw new Error('Lembar REF tidak ditemukan pada template.')
  const text = (v: ExcelJS.CellValue): string => (v === null || v === undefined ? '' : typeof v === 'object' ? ('result' in v ? String(v.result ?? '') : 'richText' in v ? v.richText.map(t => t.text).join('') : '') : String(v)).trim()
  const codes: RefData['codes'] = new Map()
  const docTypes = new Set<string>()
  let inDocs = false
  ws.eachRow({ includeEmpty: false }, row => {
    const code = text(row.getCell(1).value)
    const rate = Number(text(row.getCell(3).value))
    if (/^\d{2}-\d{3}-\d{2}$/.test(code) && Number.isFinite(rate)) codes.set(code, { name: text(row.getCell(2).value), rate })
    const f = text(row.getCell(6).value)
    if (f === 'Kode Dokumen') { inDocs = true; return }
    if (inDocs && f) docTypes.add(f)
    else if (inDocs && !f) inDocs = false
  })
  if (codes.size < 50) throw new Error('Daftar kode objek pajak pada lembar REF kosong atau tidak terbaca.')
  return { codes, docTypes }
}

// ── Rows ─────────────────────────────────────────────────────────────────────

export type WithholdingRecord = {
  id: string
  date: string // YYYY-MM-DD
  masa: string // YYYY-MM
  base: number
  rate: number
  tax: number
  party_name: string | null
  party_npwp: string | null
  type_name: string
  tax_object_code: string | null
  entry_number: string
  entry_reference: string | null
}

export type BppuRow = {
  month: number
  year: number
  counterpartTin: string
  recipientTku: string
  facility: 'N/A'
  objectCode: string
  base: number
  rate: number
  tax: number
  docType: string
  docNumber: string
  docDate: string
  withholderTku: string
  paymentOption: 'N/A'
  withholdingDate: string
}

export type Issue = { recordId: string; label: string; problem: string }

const label = (r: WithholdingRecord) => `${r.party_name ?? '(tanpa nama)'} — ${r.type_name} (${r.entry_number}, ${r.date})`
const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

export function buildBppuRows(records: WithholdingRecord[], withholderTin: string, ref: RefData): { rows: BppuRow[]; issues: Issue[] } {
  const rows: BppuRow[] = []
  const issues: Issue[] = []
  const withholderTku = headOfficeTku(withholderTin)

  for (const r of records) {
    const problems: string[] = []
    const tin = toTin16(r.party_npwp)
    if (!tin) problems.push('NPWP/NIK penerima belum diisi atau bukan 15/16 digit (Coretax mewajibkannya valid)')
    const code = r.tax_object_code?.trim() ?? ''
    const known = code ? ref.codes.get(code) : undefined
    if (!code) problems.push('jenis pemotongan ini belum punya kode objek pajak (isi di tab Katalog)')
    else if (!known) problems.push(`kode objek pajak ${code} tidak ada di daftar REF template`)
    else if (Math.abs(known.rate - r.rate) > 1e-9) {
      problems.push(`tarif ${r.rate}% tidak sama dengan tarif ${known.rate}% untuk kode ${code}; Coretax menolak tarif yang tidak sesuai kecuali memakai fasilitas`)
    }
    if (!(r.base > 0)) problems.push('DPP harus lebih dari 0')
    if (!isIso(r.date) || !/^\d{4}-\d{2}$/.test(r.masa) || r.date.slice(0, 7) < r.masa) problems.push('tanggal pemotongan tidak boleh lebih awal dari masa pajak')
    const docNumber = (r.entry_reference ?? '').trim() || r.entry_number
    if (!ref.docTypes.has(DEFAULT_DOC_TYPE)) problems.push(`jenis dokumen ${DEFAULT_DOC_TYPE} tidak ada di REF template`)

    if (problems.length > 0) { issues.push({ recordId: r.id, label: label(r), problem: problems.join('; ') }); continue }
    rows.push({
      month: Number(r.masa.slice(5, 7)), year: Number(r.masa.slice(0, 4)),
      counterpartTin: tin!, recipientTku: headOfficeTku(tin!), facility: 'N/A',
      objectCode: code, base: r.base, rate: r.rate, tax: r.tax,
      docType: DEFAULT_DOC_TYPE, docNumber, docDate: r.date,
      withholderTku, paymentOption: 'N/A', withholdingDate: r.date,
    })
  }
  return { rows, issues }
}

// ── Workbook patching (the shared engine lives in ./excelTemplate) ───────────────────────────

const BPPU_LAYOUT: TemplateLayout = {
  name: 'BPPU Excel to XML (versi 3)', headers: BPPU_HEADERS, headerRow: 3, firstRow: 4, tinCell: 'C1', tableCols: ['B', 'P'], lastCol: 'S',
  xmlRoot: 'BpuBulk', lastXmlPath: '/BpuBulk/ListOfBpu/Bpu/WithholdingDate',
}

export const assertBppuTemplate = (zip: JSZip) => assertTemplate(zip, BPPU_LAYOUT)

export async function fillBppuTemplate(template: Buffer, withholderTin: string, rows: BppuRow[]): Promise<Buffer> {
  const cells = rows.map((x): FilledCell[] => [
    { col: 'B', kind: 'num', value: x.month }, { col: 'C', kind: 'num', value: x.year },
    { col: 'D', kind: 'str', value: x.counterpartTin }, { col: 'E', kind: 'str', value: x.recipientTku }, { col: 'F', kind: 'str', value: x.facility }, { col: 'G', kind: 'str', value: x.objectCode },
    { col: 'H', kind: 'num', value: x.base }, { col: 'I', kind: 'formula', cached: x.rate },
    { col: 'J', kind: 'str', value: x.docType }, { col: 'K', kind: 'str', value: x.docNumber }, { col: 'L', kind: 'date', value: x.docDate },
    { col: 'M', kind: 'str', value: x.withholderTku }, { col: 'N', kind: 'str', value: x.paymentOption }, { col: 'O', kind: 'blank' },
    { col: 'P', kind: 'date', value: x.withholdingDate }, { col: 'R', kind: 'formula', cached: x.tax },
  ])
  return fillTemplate(template, BPPU_LAYOUT, withholderTin, cells)
}
