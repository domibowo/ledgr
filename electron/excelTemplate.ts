// Fills one of DJP's "Excel to XML" converter workbooks (BPPU, BPMP, BPA1 …) with rows.
//
// All of them share one design: a DATA sheet whose Table maps its columns to an XML schema (that is how
// Excel exports the XML Coretax imports), the withholder's TIN in one mapped cell above the table, and
// reference lists in a REF sheet. The workbook is patched at the XML level so that map, the validations and
// the styles survive; re-saving it through a spreadsheet library would silently drop the XML map. A layout
// that is not the one a caller declares is refused rather than guessed.
import JSZip from 'jszip'

export type TemplateLayout = {
  /** Display name, used in error messages. */
  name: string
  /** Table column names in order, as printed in the header row. */
  headers: readonly string[]
  headerRow: number
  firstRow: number
  /** The mapped cell that holds the withholder's TIN (e.g. "C1"). */
  tinCell: string
  /** First and last column of the table (e.g. ["B", "P"]). */
  tableCols: readonly [string, string]
  /** Last column used on the sheet (formulas may sit outside the table), for the sheet's dimension. */
  lastCol: string
  /** Root element of the XML map, e.g. "BpuBulk". */
  xmlRoot: string
  /** The last column's XML path, to recognise the mapping. */
  lastXmlPath: string
}

export type FilledCell =
  | { col: string; kind: 'str'; value: string }
  | { col: string; kind: 'num'; value: number }
  | { col: string; kind: 'date'; value: string } // YYYY-MM-DD
  | { col: string; kind: 'blank' }
  /** Repeats the template's own formula for this column (taken from its first sample row); `cached` is the value to show until Excel recalculates, and is written as a plain number when the template has no such formula. */
  | { col: string; kind: 'formula'; cached: number }

// XML 1.0 cannot carry most control characters, so they are dropped (tab, LF and CR are legal).
const stripControl = (s: string) => Array.from(s).filter(ch => { const c = ch.charCodeAt(0); return c >= 0x20 || c === 0x09 || c === 0x0a || c === 0x0d }).join('')
export const xmlEscape = (s: string) => stripControl(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const excelSerial = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000) + 25569
}

const read = async (zip: JSZip, name: string) => {
  const f = zip.file(name)
  if (!f) throw new Error(`Berkas template tidak lengkap: ${name} tidak ditemukan. Gunakan berkas asli dari pajak.go.id.`)
  return f.async('string')
}

const colIndex = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)

/** Checks the workbook is the layout the caller was written for, before anything is written. */
export async function assertTemplate(zip: JSZip, layout: TemplateLayout): Promise<void> {
  const notRecognised = `Berkas ini bukan template "${layout.name}" DJP yang dikenali. Unduh yang terbaru dari pajak.go.id, atau minta pembaruan Ledgr jika DJP mengubah formatnya.`
  const table = await read(zip, 'xl/tables/table1.xml')
  const maps = await read(zip, 'xl/xmlMaps.xml')
  const cols = [...table.matchAll(/<tableColumn [^>]*?\bname="([^"]*)"/g)].map(m => m[1])
  const [c0, c1] = layout.tableCols
  const single = await read(zip, 'xl/tables/tableSingleCells1.xml')
  const ok = new RegExp(`ref="${c0}${layout.headerRow}:${c1}\\d+"`).test(table)
    && cols.length === layout.headers.length && layout.headers.every((h, i) => cols[i] === h)
    && table.includes(`xpath="${layout.lastXmlPath}"`) && maps.includes(`name="${layout.xmlRoot}"`)
    && new RegExp(`<singleXmlCell [^>]*r="${layout.tinCell}"`).test(single)
  if (!ok) throw new Error(notRecognised)
}

function firstRowInfo(sheet: string, row: number) {
  const m = sheet.match(new RegExp(`<row r="${row}"[^>]*>(.*?)</row>`, 's'))
  const styles: Record<string, string> = {}
  const formulas: Record<string, string> = {}
  if (!m) return { styles, formulas }
  for (const c of m[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
    const s = c[2].match(/\bs="(\d+)"/)
    if (s) styles[c[1]] = s[1]
    const f = c[3]?.match(/<f[^>]*>(.*?)<\/f>/s)
    if (f) formulas[c[1]] = f[1]
  }
  return { styles, formulas }
}

export async function fillTemplate(template: Buffer, layout: TemplateLayout, tin: string, rows: FilledCell[][]): Promise<Buffer> {
  if (rows.length === 0) throw new Error('Tidak ada baris untuk diisikan.')
  const zip = await JSZip.loadAsync(template)
  await assertTemplate(zip, layout)

  let sheet = await read(zip, 'xl/worksheets/sheet1.xml')
  const { styles, formulas } = firstRowInfo(sheet, layout.firstRow)
  const sAttr = (col: string) => (styles[col] ? ` s="${styles[col]}"` : '')
  const first = layout.firstRow

  const body = rows.map((cells, i) => {
    const r = first + i
    const sorted = [...cells].sort((a, b) => colIndex(a.col) - colIndex(b.col))
    const xml = sorted.map(c => {
      const ref = `${c.col}${r}`
      switch (c.kind) {
        case 'str': return `<c r="${ref}"${sAttr(c.col)} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(c.value)}</t></is></c>`
        case 'num': return `<c r="${ref}"${sAttr(c.col)}><v>${c.value}</v></c>`
        case 'date': return `<c r="${ref}"${sAttr(c.col)}><v>${excelSerial(c.value)}</v></c>`
        case 'blank': return `<c r="${ref}"${sAttr(c.col)}/>`
        case 'formula': {
          const f = formulas[c.col]
          if (!f) return `<c r="${ref}"${sAttr(c.col)}><v>${c.cached}</v></c>` // no formula in this template: the value is written as is
          // the template's own formula, moved from its sample row to this row
          const moved = f.replace(new RegExp(`(?<![A-Za-z$])([A-Z]{1,3})${first}(?![0-9])`, 'g'), `$1${r}`)
          return `<c r="${ref}"${sAttr(c.col)}><f>${moved}</f><v>${c.cached}</v></c>`
        }
      }
    }).join('')
    return `<row r="${r}">${xml}</row>`
  }).join('')
  const last = first + rows.length - 1

  const cut = sheet.search(new RegExp(`<row r="${first}"`))
  const end = sheet.indexOf('</sheetData>')
  if (cut < 0 || end < 0) throw new Error('Struktur lembar DATA pada template tidak dikenali.')
  sheet = sheet.slice(0, cut) + body + sheet.slice(end)

  const tinRe = new RegExp(`<c r="${layout.tinCell}"([^>]*?)\\s+t="s"([^>]*)>.*?</c>`)
  if (!tinRe.test(sheet)) throw new Error(`Sel NPWP Pemotong (${layout.tinCell}) pada template tidak ditemukan.`)
  sheet = sheet.replace(tinRe, (_m, a: string, b: string) => `<c r="${layout.tinCell}"${a}${b} t="inlineStr"><is><t>${xmlEscape(tin)}</t></is></c>`)
  sheet = sheet.replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:${layout.lastCol}${last}"/>`)
  // dropdown validations cover the data rows only (both the x14 and the plain form)
  const resize = (_m: string, a: string, b: string) => `${a}${first}:${b}${last}`
  sheet = sheet.replace(/<xm:sqref>([^<]*)<\/xm:sqref>/g, (_m, list: string) => `<xm:sqref>${list.replace(new RegExp(`([A-Z]+)${first}:([A-Z]+)\\d+`, 'g'), resize)}</xm:sqref>`)
  sheet = sheet.replace(/\ssqref="([^"]*)"/g, (_m, list: string) => ` sqref="${list.replace(new RegExp(`([A-Z]+)${first}:([A-Z]+)\\d+`, 'g'), resize)}"`)
  zip.file('xl/worksheets/sheet1.xml', sheet)

  const [c0, c1] = layout.tableCols
  const table = (await read(zip, 'xl/tables/table1.xml')).replace(new RegExp(`ref="${c0}${layout.headerRow}:${c1}\\d+"`, 'g'), `ref="${c0}${layout.headerRow}:${c1}${last}"`)
  zip.file('xl/tables/table1.xml', table)

  // The cached calculation chain would point at cells that no longer exist; Excel rebuilds it.
  if (zip.file('xl/calcChain.xml')) {
    zip.remove('xl/calcChain.xml')
    const types = zip.file('[Content_Types].xml')
    if (types) zip.file('[Content_Types].xml', (await types.async('string')).replace(/<Override [^>]*calcChain[^>]*\/>/, ''))
    const rels = zip.file('xl/_rels/workbook.xml.rels')
    if (rels) zip.file('xl/_rels/workbook.xml.rels', (await rels.async('string')).replace(/<Relationship [^>]*calcChain[^>]*\/>/, ''))
  }
  const wb = await read(zip, 'xl/workbook.xml')
  zip.file('xl/workbook.xml', wb.replace(/<calcPr ([^>]*?)\/>/, (m, a: string) => (/fullCalcOnLoad/.test(a) ? m : `<calcPr ${a} fullCalcOnLoad="1"/>`)))

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
