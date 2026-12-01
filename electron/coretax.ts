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

export const BPPU_HEADERS = [
  'Masa Pajak', 'Tahun Pajak', 'NPWP', 'ID TKU Penerima Penghasilan', 'Fasilitas', 'Kode Objek Pajak', 'DPP', 'Tarif',
  'Jenis Dok. Referensi', 'Nomor Dok. Referensi', 'Tanggal Dok. Referensi', 'ID TKU Pemotong', 'Opsi Pembayaran (IP)',
  'Nomor SP2D (IP)', 'Tanggal Pemotongan',
] as const

const FIRST_ROW = 4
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

// ── Workbook patching ────────────────────────────────────────────────────────

// XML 1.0 cannot carry most control characters, so they are dropped (tab, LF and CR are legal).
const stripControl = (s: string) => Array.from(s).filter(ch => { const c = ch.charCodeAt(0); return c >= 0x20 || c === 0x09 || c === 0x0a || c === 0x0d }).join('')
const xmlEscape = (s: string) => stripControl(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const excelSerial = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000) + 25569
}

const read = async (zip: JSZip, name: string) => {
  const f = zip.file(name)
  if (!f) throw new Error(`Berkas template tidak lengkap: ${name} tidak ditemukan. Gunakan berkas asli "BPPU Excel to XML" dari pajak.go.id.`)
  return f.async('string')
}

/**
 * Checks that the workbook is the layout this code was written for (the DATA sheet's Table1 with the
 * 15 BPPU columns mapped to /BpuBulk/ListOfBpu/Bpu, and the TIN cell at C1) before anything is written.
 */
export async function assertBppuTemplate(zip: JSZip): Promise<void> {
  const notRecognised = 'Berkas ini bukan template "BPPU Excel to XML" DJP yang dikenali (versi 3). Unduh yang terbaru dari pajak.go.id, atau minta pembaruan Ledgr jika DJP mengubah formatnya.'
  const table = await read(zip, 'xl/tables/table1.xml')
  const maps = await read(zip, 'xl/xmlMaps.xml')
  const cols = [...table.matchAll(/<tableColumn [^>]*?\bname="([^"]*)"/g)].map(m => m[1])
  const ok = /name="Table1"/.test(table) && /ref="B3:P\d+"/.test(table)
    && cols.length === BPPU_HEADERS.length && BPPU_HEADERS.every((h, i) => cols[i] === h)
    && /xpath="\/BpuBulk\/ListOfBpu\/Bpu\/WithholdingDate"/.test(table) && /name="BpuBulk"/.test(maps)
    && /<singleXmlCell [^>]*r="C1"/.test(await read(zip, 'xl/tables/tableSingleCells1.xml'))
  if (!ok) throw new Error(notRecognised)
}

type CellStyles = Record<string, string>

function stylesOfFirstRow(sheet: string): CellStyles {
  const row = sheet.match(new RegExp(`<row r="${FIRST_ROW}"[^>]*>(.*?)</row>`, 's'))
  const out: CellStyles = {}
  if (!row) return out
  for (const m of row[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>)/g)) {
    const s = m[2].match(/\bs="(\d+)"/)
    if (s) out[m[1]] = s[1]
  }
  return out
}

export async function fillBppuTemplate(template: Buffer, withholderTin: string, rows: BppuRow[]): Promise<Buffer> {
  if (rows.length === 0) throw new Error('Tidak ada baris untuk diisikan.')
  const zip = await JSZip.loadAsync(template)
  await assertBppuTemplate(zip)

  let sheet = await read(zip, 'xl/worksheets/sheet1.xml')
  const style = stylesOfFirstRow(sheet)
  const sAttr = (col: string) => (style[col] ? ` s="${style[col]}"` : '')
  const str = (col: string, r: number, v: string) => `<c r="${col}${r}"${sAttr(col)} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(v)}</t></is></c>`
  const num = (col: string, r: number, v: number) => `<c r="${col}${r}"${sAttr(col)}><v>${v}</v></c>`
  const blank = (col: string, r: number) => `<c r="${col}${r}"${sAttr(col)}/>`

  const body = rows.map((x, i) => {
    const r = FIRST_ROW + i
    return `<row r="${r}" spans="1:19">`
      + num('B', r, x.month) + num('C', r, x.year)
      + str('D', r, x.counterpartTin) + str('E', r, x.recipientTku) + str('F', r, x.facility) + str('G', r, x.objectCode)
      + num('H', r, x.base)
      + `<c r="I${r}"${sAttr('I')}><f>VLOOKUP(G${r},REF!$A$2:$C$250,3,0)</f><v>${x.rate}</v></c>`
      + str('J', r, x.docType) + str('K', r, x.docNumber) + num('L', r, excelSerial(x.docDate))
      + str('M', r, x.withholderTku) + str('N', r, x.paymentOption) + blank('O', r)
      + num('P', r, excelSerial(x.withholdingDate))
      + `<c r="R${r}"><f>Table1[[#This Row],[DPP]]*Table1[[#This Row],[Tarif]]/100</f><v>${x.tax}</v></c>`
      + `</row>`
  }).join('')
  const last = FIRST_ROW + rows.length - 1

  const cut = sheet.search(new RegExp(`<row r="${FIRST_ROW}"`))
  const end = sheet.indexOf('</sheetData>')
  if (cut < 0 || end < 0) throw new Error('Struktur lembar DATA pada template tidak dikenali.')
  sheet = sheet.slice(0, cut) + body + sheet.slice(end)

  if (!/<c r="C1"[^>]*>.*?<\/c>/.test(sheet)) throw new Error('Sel NPWP Pemotong (C1) pada template tidak ditemukan.')
  sheet = sheet.replace(/<c r="C1"([^>]*?)\s+t="s"([^>]*)>.*?<\/c>/, (_m, a: string, b: string) => `<c r="C1"${a}${b} t="inlineStr"><is><t>${xmlEscape(withholderTin)}</t></is></c>`)
  sheet = sheet.replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:S${last}"/>`)
  // dropdown validations cover the data rows only
  sheet = sheet.replace(/<xm:sqref>([A-Z]+)4:([A-Z]+)\d+<\/xm:sqref>/g, (_m, a: string, b: string) => `<xm:sqref>${a}4:${b}${last}</xm:sqref>`)
  zip.file('xl/worksheets/sheet1.xml', sheet)

  const table = (await read(zip, 'xl/tables/table1.xml')).replace(/ref="B3:P\d+"/g, `ref="B3:P${last}"`)
  zip.file('xl/tables/table1.xml', table)

  // The cached calculation chain would point at cells that no longer exist; Excel rebuilds it.
  zip.remove('xl/calcChain.xml')
  const types = zip.file('[Content_Types].xml')
  if (types) zip.file('[Content_Types].xml', (await types.async('string')).replace(/<Override [^>]*calcChain[^>]*\/>/, ''))
  const rels = zip.file('xl/_rels/workbook.xml.rels')
  if (rels) zip.file('xl/_rels/workbook.xml.rels', (await rels.async('string')).replace(/<Relationship [^>]*calcChain[^>]*\/>/, ''))
  const wb = await read(zip, 'xl/workbook.xml')
  zip.file('xl/workbook.xml', wb.replace(/<calcPr ([^>]*?)\/>/, (m, a: string) => (/fullCalcOnLoad/.test(a) ? m : `<calcPr ${a} fullCalcOnLoad="1"/>`)))

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
