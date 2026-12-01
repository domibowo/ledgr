import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  BPA1_HEADERS, BPA1_LAYOUT, BPMP_HEADERS, BPMP_LAYOUT, assertBpa1Template, assertBpmpTemplate,
  buildA1Rows, buildBpmpRows, fillBpa1Template, fillBpmpTemplate, type A1Input, type BpmpInput,
} from './coretaxPph21'
import type { TemplateLayout } from './excelTemplate'

const TIN = '3172022408981234'

async function fake(layout: TemplateLayout, sampleRow: string, lastCol: string, extra = ''): Promise<Buffer> {
  const zip = new JSZip()
  const [c0, c1] = layout.tableCols
  zip.file('[Content_Types].xml', '<Types><Override PartName="/xl/calcChain.xml" ContentType="x"/></Types>')
  zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId9" Type="http://x/calcChain" Target="calcChain.xml"/></Relationships>')
  zip.file('xl/calcChain.xml', '<calcChain/>')
  zip.file('xl/workbook.xml', '<workbook><calcPr calcId="191029"/></workbook>')
  zip.file('xl/xmlMaps.xml', `<MapInfo><Map ID="3" Name="x" RootElement="${layout.xmlRoot}"/><xsd:element name="${layout.xmlRoot}"/></MapInfo>`)
  zip.file('xl/tables/tableSingleCells1.xml', `<singleXmlCells><singleXmlCell id="2" r="${layout.tinCell}"/></singleXmlCells>`)
  const cols = layout.headers.map((h, i) => `<tableColumn id="${i + 1}" name="${h}"><xmlColumnPr xpath="${i === layout.headers.length - 1 ? layout.lastXmlPath : '/x'}"/></tableColumn>`).join('')
  zip.file('xl/tables/table1.xml', `<table name="T" ref="${c0}${layout.headerRow}:${c1}${layout.firstRow + 2}"><autoFilter ref="${c0}${layout.headerRow}:${c1}${layout.firstRow + 2}"/><tableColumns count="${layout.headers.length}">${cols}</tableColumns></table>`)
  const tinRow = `<row r="1"><c r="${layout.tinCell}" s="3" t="s"><v>5</v></c></row>`
  zip.file('xl/worksheets/sheet1.xml', `<worksheet><dimension ref="A1:${lastCol}${layout.firstRow + 2}"/><sheetData>${tinRow}${sampleRow}<row r="${layout.firstRow + 1}"><c r="B${layout.firstRow + 1}"><v>9</v></c></row></sheetData><dataValidations><dataValidation sqref="J${layout.firstRow}:J${layout.firstRow + 2} B${layout.firstRow}:B${layout.firstRow + 2}"/></dataValidations>${extra}</worksheet>`)
  return zip.generateAsync({ type: 'nodebuffer' })
}
const part = async (b: Buffer, n: string) => (await JSZip.loadAsync(b)).file(n)!.async('string')

const bpmpSample = '<row r="5"><c r="B5" s="1"><v>1</v></c><c r="K5" s="2"><v>6300001</v></c><c r="L5" s="5"><f>IF(OR(G5="TK/0",G5="K/0"),P5,IF(G5="K/1",Q5,R5))</f><v>1</v></c><c r="N5" s="4"><v>45658</v></c><c r="P5"><f>IF(K5&lt;=5400000,0,1)</f><v>1</v></c></row>'
const a1Sample = '<row r="4"><c r="B4" s="1" t="s"><v>1</v></c><c r="N4"><v>150000000</v></c><c r="AB4" s="3"><v>45412</v></c></row>'

const person = { name: 'Andini', tin: '3174026503880001', foreign: false, passport: null, ptkp: 'K/1', position: 'Finance Manager' }
const bpmp = (o: Partial<BpmpInput> = {}): BpmpInput => ({ lineId: 'l1', ...person, masa: '2026-05', gross: 14_545_000, rate: 6, payDate: '2026-05-25', ...o })
const a1 = (o: Partial<A1Input> = {}): A1Input => ({
  employeeId: 'e1', ...person, year: 2026, firstMonth: 1, lastMonth: 12, annualise: false,
  salary: 144_000_000, otherBenefit: 24_000_000, insurance: 6_540_000, bonus: 12_000_000, pension: 4_320_000, zakat: 0, payDate: '2026-12-25', ...o,
})

describe('BPMP rows', () => {
  it('maps a TER line to a row', () => {
    const { rows, issues } = buildBpmpRows([bpmp()], TIN)
    expect(issues).toEqual([])
    expect(rows[0]).toMatchObject({ month: 5, year: 2026, foreign: false, tin: '3174026503880001', ptkp: 'K/1', position: 'Finance Manager', gross: 14_545_000, rate: 6, tku: TIN + '000000', date: '2026-05-25' })
  })
  it('skips, with every reason, what Coretax would reject', () => {
    const cases: [Partial<BpmpInput>, RegExp][] = [
      [{ tin: null }, /NPWP\/NIK/], [{ tin: '123' }, /NPWP\/NIK/], [{ position: ' ' }, /posisi/], [{ gross: 0 }, /lebih dari 0/],
      [{ payDate: '2026-04-30' }, /tanggal pemotongan/], [{ foreign: true, tin: null, passport: null }, /paspor/],
    ]
    for (const [o, msg] of cases) {
      const r = buildBpmpRows([bpmp(o)], TIN)
      expect(r.rows, JSON.stringify(o)).toHaveLength(0)
      expect(r.issues[0].problem, JSON.stringify(o)).toMatch(msg)
    }
  })
  it('a foreign employee with a passport and no NPWP is accepted', () => {
    const r = buildBpmpRows([bpmp({ foreign: true, tin: null, passport: 'X1234567' })], TIN)
    expect(r.rows[0]).toMatchObject({ foreign: true, tin: null, passport: 'X1234567' })
  })
})

describe('BPA1 rows', () => {
  it('full year, partial year (started mid-year, resident all year) and annualised', () => {
    expect(buildA1Rows([a1()], TIN).rows[0]).toMatchObject({ status: 'FullYear', monthsWorked: 0 })
    expect(buildA1Rows([a1({ firstMonth: 9 })], TIN).rows[0]).toMatchObject({ status: 'PartialYear', monthsWorked: 0 })
    expect(buildA1Rows([a1({ firstMonth: 1, lastMonth: 8, annualise: true })], TIN).rows[0]).toMatchObject({ status: 'Annualized', monthsWorked: 8 })
    expect(buildA1Rows([a1({ firstMonth: 9, annualise: true })], TIN).rows[0]).toMatchObject({ status: 'Annualized', monthsWorked: 4 })
  })
  it('refuses what Coretax needs and is missing', () => {
    expect(buildA1Rows([a1({ tin: null, foreign: true, passport: 'P1' })], TIN).issues[0].problem).toMatch(/NPWP\/NIK wajib untuk bukti potong A1/)
    expect(buildA1Rows([a1({ position: '' })], TIN).issues[0].problem).toMatch(/posisi/)
    expect(buildA1Rows([a1({ salary: 0, otherBenefit: 0, insurance: 0, bonus: 0 })], TIN).issues[0].problem).toMatch(/lebih dari 0/)
    expect(buildA1Rows([a1({ payDate: '2026-11-30' })], TIN).issues[0].problem).toMatch(/tanggal pemotongan/)
  })
})

describe('filling the converter workbooks', () => {
  it('recognises each layout and refuses the other one', async () => {
    const m = await JSZip.loadAsync(await fake(BPMP_LAYOUT, bpmpSample, 'V'))
    await expect(assertBpmpTemplate(m)).resolves.toBeUndefined()
    await expect(assertBpa1Template(m)).rejects.toThrow(/bukan template/)
    const a = await JSZip.loadAsync(await fake(BPA1_LAYOUT, a1Sample, 'AB'))
    await expect(assertBpa1Template(a)).resolves.toBeUndefined()
    await expect(assertBpmpTemplate(a)).rejects.toThrow(/bukan template/)
    expect(BPMP_HEADERS).toHaveLength(13)
    expect(BPA1_HEADERS).toHaveLength(27)
  })

  it('BPMP: rows from row 5, the TIN in B1, the template\'s own Tarif formula moved to each row, tables and validations resized', async () => {
    const { rows } = buildBpmpRows([bpmp(), bpmp({ lineId: 'l2', name: 'A&B', ptkp: 'TK/0', gross: 6_300_000, rate: 0.75 })], TIN)
    const out = await fillBpmpTemplate(await fake(BPMP_LAYOUT, bpmpSample, 'V'), TIN, rows)
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toMatch(/<c r="B1" s="3" t="inlineStr"><is><t>3172022408981234<\/t><\/is><\/c>/)
    expect(sheet).toContain('<dimension ref="A1:V6"/>')
    expect(sheet).toContain('<row r="5">')
    expect(sheet).toContain('<row r="6">')
    expect(sheet).not.toContain('<row r="7"')
    expect(sheet).toContain('<f>IF(OR(G5="TK/0",G5="K/0"),P5,IF(G5="K/1",Q5,R5))</f><v>6</v>')
    expect(sheet).toContain('<f>IF(OR(G6="TK/0",G6="K/0"),P6,IF(G6="K/1",Q6,R6))</f><v>0.75</v>')
    expect(sheet).toMatch(/<c r="B5" s="1"><v>5<\/v><\/c>/)
    expect(sheet).toContain('sqref="J5:J6 B5:B6"')
    expect(sheet).toContain('<c r="D6" t="inlineStr"') // Resident
    expect(await part(out, 'xl/tables/table1.xml')).toContain('ref="B4:N6"')
    expect(await part(out, 'xl/workbook.xml')).toContain('fullCalcOnLoad="1"')
    expect((await JSZip.loadAsync(out)).file('xl/calcChain.xml')).toBeNull()
  })

  it('BPMP: helper columns carry the TER rate of each category for that gross', async () => {
    const { rows } = buildBpmpRows([bpmp({ gross: 6_300_000, rate: 0.75 })], TIN)
    const sheet = await part(await fillBpmpTemplate(await fake(BPMP_LAYOUT, bpmpSample, 'V'), TIN, rows), 'xl/worksheets/sheet1.xml')
    // A: 5,95 jt - 6,3 jt = 0,75%; B: 6,2 - 6,5 jt = 0,25%; C: up to 6,6 jt = 0%
    expect(sheet).toMatch(/<c r="P5"[^>]*><f>[^<]*<\/f><v>0\.75<\/v>/)
    expect(sheet).toMatch(/<c r="Q5"><v>0\.25<\/v><\/c>/)
    expect(sheet).toMatch(/<c r="R5"><v>0<\/v><\/c>/)
  })

  it('BPA1: rows from row 4, the TIN in C1, table B3:AB resized, all 27 columns written in order', async () => {
    const { rows } = buildA1Rows([a1(), a1({ employeeId: 'e2', firstMonth: 1, lastMonth: 8, annualise: true })], TIN)
    const out = await fillBpa1Template(await fake(BPA1_LAYOUT, a1Sample, 'AB'), TIN, rows)
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toMatch(/<c r="C1" s="3" t="inlineStr"><is><t>3172022408981234<\/t><\/is><\/c>/)
    expect(sheet).toContain('<dimension ref="A1:AB5"/>')
    expect(await part(out, 'xl/tables/table1.xml')).toContain('ref="B3:AB5"')
    const row4 = sheet.match(/<row r="4">(.*?)<\/row>/)![1]
    const cols = [...row4.matchAll(/<c r="([A-Z]+)4"/g)].map(m => m[1])
    expect(cols).toEqual(['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'AA', 'AB'])
    expect(row4).toContain('<t xml:space="preserve">FullYear</t>')
    expect(sheet).toContain('<t xml:space="preserve">Annualized</t>')
    expect(row4).toMatch(/<c r="N4"><v>144000000<\/v><\/c>/)
    expect(row4).toMatch(/<c r="Z4"><v>0<\/v><\/c>/) // PPh 21 already withheld: 0, as DJP's instructions say
    expect(row4).toMatch(/<c r="AB4" s="3"><v>46381<\/v><\/c>/) // 2026-12-25
  })
})
