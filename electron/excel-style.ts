import ExcelJS from 'exceljs'

// The (free) `xlsx` package can't write cell styles at all — bold/fill/border are
// silently dropped on save. `exceljs` is used here specifically because it supports
// real styling, so exported sheets look like an actual financial statement.

export const COLOR = {
  brand:       'FF1A5276',
  brandLight:  'FFD6EAF8',
  brandLighter:'FFEEF5FB',
  white:       'FFFFFFFF',
  border:      'FFB9C4CC',
  text:        'FF1A252F',
  textMuted:   'FF566573',
}

export const THIN: ExcelJS.Border = { style: 'thin', color: { argb: COLOR.border } }
export const THICK: ExcelJS.Border = { style: 'medium', color: { argb: COLOR.brand } }
export const CURRENCY_FMT = '#,##0;[Red](#,##0)'

export function newSheet(wb: ExcelJS.Workbook, name: string, colWidths: number[]): ExcelJS.Worksheet {
  const sheet = wb.addWorksheet(name, { views: [{ showGridLines: false }] })
  colWidths.forEach((w, i) => { sheet.getColumn(i + 1).width = w })
  return sheet
}

// Company name / report title / period block, merged across `lastCol` columns.
export function addTitleBlock(sheet: ExcelJS.Worksheet, lastCol: number, companyName: string, title: string, period: string, note?: string) {
  const line = (text: string, font: Partial<ExcelJS.Font>, height = 16) => {
    const row = sheet.addRow([text])
    sheet.mergeCells(row.number, 1, row.number, lastCol)
    const cell = row.getCell(1)
    cell.font = font
    cell.alignment = { horizontal: 'center', vertical: 'middle' }
    row.height = height
  }
  line(companyName, { bold: true, size: 14, color: { argb: COLOR.brand } }, 22)
  line(title, { bold: true, size: 12, color: { argb: COLOR.text } }, 18)
  line(period, { size: 10, italic: true, color: { argb: COLOR.textMuted } })
  if (note) line(note, { size: 9, italic: true, color: { argb: COLOR.textMuted } })
  sheet.addRow([])
}

// Bold column header row (e.g. "Uraian | Catatan | Jumlah (Rp)") — white on brand fill.
export function addColumnHeaders(sheet: ExcelJS.Worksheet, labels: string[]) {
  const row = sheet.addRow(labels)
  row.eachCell(cell => {
    cell.font = { bold: true, color: { argb: COLOR.white } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.brand } }
    cell.border = { top: THIN, bottom: THIN, left: THIN, right: THIN }
    cell.alignment = { vertical: 'middle' }
  })
  row.height = 20
  return row
}

// Section header (e.g. "PENDAPATAN", "ASET") merged across `lastCol`, light brand fill.
export function addSection(sheet: ExcelJS.Worksheet, label: string, lastCol: number) {
  const row = sheet.addRow([label])
  sheet.mergeCells(row.number, 1, row.number, lastCol)
  const cell = row.getCell(1)
  cell.font = { bold: true, color: { argb: COLOR.brand } }
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.brandLight } }
  cell.alignment = { indent: 1, vertical: 'middle' }
  row.height = 18
  return row
}

// A plain line item: label in column 1 (indented), amount right-aligned & currency-formatted
// in `amountCol`. Pass `values` for rows with more than one numeric column (e.g. Trial Balance).
export function addItem(sheet: ExcelJS.Worksheet, label: string, values: (number | string | null)[], indent = 2) {
  const row = sheet.addRow([label, ...values])
  row.getCell(1).alignment = { indent }
  for (let c = 2; c <= values.length + 1; c++) {
    const cell = row.getCell(c)
    if (typeof cell.value === 'number') { cell.numFmt = CURRENCY_FMT; cell.alignment = { horizontal: 'right' } }
  }
  return row
}

// Subtotal line ("Jumlah Aset Lancar", "TOTAL PENDAPATAN") — bold, thin top border, light fill.
export function addSubtotal(sheet: ExcelJS.Worksheet, label: string, values: (number | null)[], labelSpan: number) {
  const row = sheet.addRow([label, ...Array(labelSpan - 1).fill(null), ...values])
  sheet.mergeCells(row.number, 1, row.number, labelSpan)
  row.eachCell({ includeEmpty: true }, cell => {
    cell.font = { bold: true, color: { argb: COLOR.text } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.brandLighter } }
    cell.border = { top: THIN }
    if (typeof cell.value === 'number') { cell.numFmt = CURRENCY_FMT; cell.alignment = { horizontal: 'right' } }
  })
  return row
}

// Grand total ("TOTAL ASET", "LABA (RUGI) BERSIH") — bold, brand-colored double-weight border.
export function addGrandTotal(sheet: ExcelJS.Worksheet, label: string, values: (number | null)[], labelSpan: number) {
  const row = sheet.addRow([label, ...Array(labelSpan - 1).fill(null), ...values])
  sheet.mergeCells(row.number, 1, row.number, labelSpan)
  row.eachCell({ includeEmpty: true }, cell => {
    cell.font = { bold: true, size: 11, color: { argb: COLOR.brand } }
    cell.border = { top: THICK, bottom: THICK }
    if (typeof cell.value === 'number') { cell.numFmt = CURRENCY_FMT; cell.alignment = { horizontal: 'right' } }
  })
  row.height = 20
  return row
}
