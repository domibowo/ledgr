import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { BPPU_HEADERS, assertBppuTemplate, buildBppuRows, fillBppuTemplate, headOfficeTku, toTin16, type RefData, type WithholdingRecord } from './coretax'

const REF: RefData = {
  codes: new Map([['24-104-03', { name: 'Jasa Konsultan', rate: 2 }], ['28-403-02', { name: 'Persewaan Tanah dan/atau Bangunan', rate: 10 }]]),
  docTypes: new Set(['CommercialInvoice', 'Contract']),
}
const rec = (o: Partial<WithholdingRecord> = {}): WithholdingRecord => ({
  id: 'w1', date: '2026-10-12', masa: '2026-10', base: 10_000_000, rate: 2, tax: 200_000, party_name: 'PT Vendor', party_npwp: '09.512.774.3-014.000',
  type_name: 'PPh 23 — Jasa konsultan', tax_object_code: '24-104-03', entry_number: 'JE-0001', entry_reference: 'INV-77', ...o,
})

describe('identity numbers', () => {
  it('keeps a 16-digit NIK/NPWP and prefixes a legacy 15-digit NPWP with 0', () => {
    expect(toTin16('3172024806201234')).toBe('3172024806201234')
    expect(toTin16('09.512.774.3-014.000')).toBe('009512774301400' + '0')
    expect(toTin16('09.512.774.3-014.000')).toHaveLength(16)
  })
  it('rejects anything that is not 15 or 16 digits', () => {
    for (const v of [null, undefined, '', '123', '12345678901234567', '-']) expect(toTin16(v)).toBeNull()
  })
  it('head-office TKU is the identity plus 000000', () => {
    expect(headOfficeTku('3172024806201234')).toBe('3172024806201234000000')
  })
})

describe('buildBppuRows', () => {
  const tin = '3172022408981234'
  it('maps a valid record to a row', () => {
    const { rows, issues } = buildBppuRows([rec()], tin, REF)
    expect(issues).toEqual([])
    expect(rows).toEqual([{
      month: 10, year: 2026, counterpartTin: '0095127743014000', recipientTku: '0095127743014000000000', facility: 'N/A',
      objectCode: '24-104-03', base: 10_000_000, rate: 2, tax: 200_000, docType: 'CommercialInvoice', docNumber: 'INV-77',
      docDate: '2026-10-12', withholderTku: tin + '000000', paymentOption: 'N/A', withholdingDate: '2026-10-12',
    }])
  })
  it('falls back to the journal number when the entry has no reference', () => {
    expect(buildBppuRows([rec({ entry_reference: '  ' })], tin, REF).rows[0].docNumber).toBe('JE-0001')
    expect(buildBppuRows([rec({ entry_reference: null })], tin, REF).rows[0].docNumber).toBe('JE-0001')
  })
  it('skips, with a reason, what Coretax would reject — never exports it silently', () => {
    const cases: [Partial<WithholdingRecord>, RegExp][] = [
      [{ party_npwp: null }, /NPWP\/NIK/],
      [{ party_npwp: '1234' }, /NPWP\/NIK/],
      [{ tax_object_code: null }, /belum punya kode objek pajak/],
      [{ tax_object_code: '99-999-99' }, /tidak ada di daftar REF/],
      [{ rate: 4 }, /tarif 4% tidak sama dengan tarif 2%/],
      [{ base: 0 }, /DPP/],
      [{ date: '2026-09-30' }, /tanggal pemotongan/],
    ]
    for (const [o, msg] of cases) {
      const r = buildBppuRows([rec(o)], tin, REF)
      expect(r.rows, JSON.stringify(o)).toHaveLength(0)
      expect(r.issues[0].problem, JSON.stringify(o)).toMatch(msg)
    }
  })
  it('keeps the good rows when others are skipped, and lists every problem of a record', () => {
    const r = buildBppuRows([rec({ id: 'a' }), rec({ id: 'b', party_npwp: null, tax_object_code: null })], tin, REF)
    expect(r.rows).toHaveLength(1)
    expect(r.issues).toHaveLength(1)
    expect(r.issues[0].recordId).toBe('b')
    expect(r.issues[0].problem).toContain('NPWP/NIK')
    expect(r.issues[0].problem).toContain('kode objek pajak')
  })
  it('a rate that differs only by float noise still matches', () => {
    expect(buildBppuRows([rec({ rate: 2.0000000000001 })], tin, REF).rows).toHaveLength(1)
  })
})

// A reduced stand-in with the same parts the real template has and that fillBppuTemplate touches.
async function fakeTemplate(opts: { headers?: readonly string[] } = {}): Promise<Buffer> {
  const zip = new JSZip()
  const headers = opts.headers ?? BPPU_HEADERS
  zip.file('[Content_Types].xml', '<Types><Override PartName="/xl/calcChain.xml" ContentType="x"/><Override PartName="/xl/workbook.xml" ContentType="y"/></Types>')
  zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId5" Type="http://x/calcChain" Target="calcChain.xml"/><Relationship Id="rId1" Type="t" Target="worksheets/sheet1.xml"/></Relationships>')
  zip.file('xl/calcChain.xml', '<calcChain/>')
  zip.file('xl/workbook.xml', '<workbook><calcPr calcId="191029"/></workbook>')
  zip.file('xl/xmlMaps.xml', '<MapInfo><Map ID="3" Name="BpuBulk_Map" RootElement="BpuBulk"/><xsd:element name="BpuBulk"/></MapInfo>')
  zip.file('xl/tables/tableSingleCells1.xml', '<singleXmlCells><singleXmlCell id="2" r="C1"/></singleXmlCells>')
  const cols = headers.map((h, i) => `<tableColumn id="${i + 1}" name="${h}"><xmlColumnPr xpath="/BpuBulk/ListOfBpu/Bpu/${h === 'Tanggal Pemotongan' ? 'WithholdingDate' : 'X'}"/></tableColumn>`).join('')
  zip.file('xl/tables/table1.xml', `<table name="Table1" displayName="Table1" ref="B3:P6"><autoFilter ref="B3:P6"/><tableColumns count="15">${cols}</tableColumns></table>`)
  zip.file('xl/worksheets/sheet1.xml', '<worksheet><dimension ref="A1:S6"/><sheetData>'
    + '<row r="1"><c r="A1" s="18" t="s"><v>0</v></c><c r="B1" s="18"/><c r="C1" s="3" t="s"><v>526</v></c></row>'
    + '<row r="3"><c r="B3" t="s"><v>1</v></c></row>'
    + '<row r="4" spans="1:19"><c r="B4" s="1"><v>1</v></c><c r="D4" s="3" t="s"><v>2</v></c><c r="H4"><v>5</v></c><c r="I4" s="5"><f>VLOOKUP(G4,REF!$A$2:$C$250,3,0)</f><v>0.25</v></c><c r="L4" s="2"><v>45304</v></c></row>'
    + '<row r="5"><c r="B5"><v>9</v></c></row><row r="6"><c r="B6"><v>9</v></c></row>'
    + '</sheetData><extLst><xm:sqref>G4:G6</xm:sqref><xm:sqref>F4:F6</xm:sqref></extLst></worksheet>')
  return zip.generateAsync({ type: 'nodebuffer' })
}
const readPart = async (buf: Buffer, name: string) => (await JSZip.loadAsync(buf)).file(name)!.async('string')

const row = (o: Partial<ReturnType<typeof buildBppuRows>['rows'][number]> = {}) => ({
  ...buildBppuRows([rec()], '3172022408981234', REF).rows[0], ...o,
})

describe('fillBppuTemplate', () => {
  it('recognises the layout it was written for and refuses any other', async () => {
    await expect(assertBppuTemplate(await JSZip.loadAsync(await fakeTemplate()))).resolves.toBeUndefined()
    const reordered = [...BPPU_HEADERS].reverse()
    await expect(assertBppuTemplate(await JSZip.loadAsync(await fakeTemplate({ headers: reordered })))).rejects.toThrow(/bukan template/)
    const other = new JSZip(); other.file('hello.txt', 'x')
    await expect(fillBppuTemplate(await other.generateAsync({ type: 'nodebuffer' }), '1234567890123456', [row()])).rejects.toThrow(/tidak lengkap|tidak ditemukan/)
  })

  it('replaces the sample rows, writes the TIN, and resizes the table, dimension and validations', async () => {
    const out = await fillBppuTemplate(await fakeTemplate(), '3172022408981234', [row(), row({ docNumber: 'A&B <1>', base: 2_500_000.5 })])
    const sheet = await readPart(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toContain('<dimension ref="A1:S5"/>')
    expect(sheet).toMatch(/<c r="C1"[^>]*t="inlineStr"><is><t>3172022408981234<\/t><\/is><\/c>/)
    expect(sheet).not.toContain('<row r="6"')
    expect(sheet).toContain('<row r="5"')
    expect(sheet).toContain('A&amp;B &lt;1&gt;')
    expect(sheet).toContain('<v>2500000.5</v>')
    expect(sheet).toContain('<f>VLOOKUP(G4,REF!$A$2:$C$250,3,0)</f><v>2</v>')
    expect(sheet).toContain('<f>VLOOKUP(G5,REF!$A$2:$C$250,3,0)</f>')
    expect(sheet).toContain('<xm:sqref>G4:G5</xm:sqref>')
    expect(sheet).toContain('<xm:sqref>F4:F5</xm:sqref>')
    // styles are taken from the template's own first data row
    expect(sheet).toMatch(/<c r="D4" s="3" t="inlineStr">/)
    expect(sheet).toMatch(/<c r="B4" s="1"><v>10<\/v><\/c>/)
    // 2026-10-12 as an Excel date serial
    expect(sheet).toMatch(/<c r="L4" s="2"><v>46307<\/v><\/c>/)
    const table = await readPart(out, 'xl/tables/table1.xml')
    expect(table.match(/ref="B3:P5"/g)).toHaveLength(2)
  })

  it('drops the stale calculation chain and asks Excel to recalculate; leaves the XML map alone', async () => {
    const out = await fillBppuTemplate(await fakeTemplate(), '3172022408981234', [row()])
    const zip = await JSZip.loadAsync(out)
    expect(zip.file('xl/calcChain.xml')).toBeNull()
    expect(await readPart(out, '[Content_Types].xml')).not.toContain('calcChain')
    expect(await readPart(out, 'xl/_rels/workbook.xml.rels')).not.toContain('calcChain')
    expect(await readPart(out, 'xl/workbook.xml')).toContain('fullCalcOnLoad="1"')
    expect(await readPart(out, 'xl/xmlMaps.xml')).toContain('RootElement="BpuBulk"')
    expect(await readPart(out, 'xl/tables/tableSingleCells1.xml')).toContain('r="C1"')
  })

  it('refuses to write an empty file', async () => {
    await expect(fillBppuTemplate(await fakeTemplate(), '3172022408981234', [])).rejects.toThrow(/Tidak ada baris/)
  })
})
