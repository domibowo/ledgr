import { ipcMain, dialog } from 'electron'
import { getDb } from '../db'
import ExcelJS from 'exceljs'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'

// ── styling helpers ────────────────────────────────────────────────────────────
// The (free) `xlsx` package can't write cell styles at all — bold/fill/border are
// silently dropped on save. `exceljs` is used here specifically because it supports
// real styling, so exported reports look like an actual financial statement.

const COLOR = {
  brand:       'FF1A5276',
  brandLight:  'FFD6EAF8',
  brandLighter:'FFEEF5FB',
  white:       'FFFFFFFF',
  border:      'FFB9C4CC',
  text:        'FF1A252F',
  textMuted:   'FF566573',
}

const THIN: ExcelJS.Border = { style: 'thin', color: { argb: COLOR.border } }
const THICK: ExcelJS.Border = { style: 'medium', color: { argb: COLOR.brand } }
const CURRENCY_FMT = '#,##0;[Red](#,##0)'

function newSheet(wb: ExcelJS.Workbook, name: string, colWidths: number[]): ExcelJS.Worksheet {
  const sheet = wb.addWorksheet(name, { views: [{ showGridLines: false }] })
  colWidths.forEach((w, i) => { sheet.getColumn(i + 1).width = w })
  return sheet
}

// Company name / report title / period block, merged across `lastCol` columns.
function addTitleBlock(sheet: ExcelJS.Worksheet, lastCol: number, companyName: string, title: string, period: string, note?: string) {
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
function addColumnHeaders(sheet: ExcelJS.Worksheet, labels: string[]) {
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
function addSection(sheet: ExcelJS.Worksheet, label: string, lastCol: number) {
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
function addItem(sheet: ExcelJS.Worksheet, label: string, values: (number | string | null)[], indent = 2) {
  const row = sheet.addRow([label, ...values])
  row.getCell(1).alignment = { indent }
  for (let c = 2; c <= values.length + 1; c++) {
    const cell = row.getCell(c)
    if (typeof cell.value === 'number') { cell.numFmt = CURRENCY_FMT; cell.alignment = { horizontal: 'right' } }
  }
  return row
}

// Subtotal line ("Jumlah Aset Lancar", "TOTAL PENDAPATAN") — bold, thin top border, light fill.
function addSubtotal(sheet: ExcelJS.Worksheet, label: string, values: (number | null)[], labelSpan: number) {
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
function addGrandTotal(sheet: ExcelJS.Worksheet, label: string, values: (number | null)[], labelSpan: number) {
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

// ── Real-data queries ─────────────────────────────────────────────────────────
// Replaces the MOCK_* fixtures below for report types where the underlying
// data model supports it (P&L, Balance Sheet, Trial Balance, Ledger summary).
// CASH_FLOW and AGING still fall back to mock data — the schema has no
// operating/investing/financing tagging and no AR/invoice sub-ledger yet,
// so a "real" number there would just be a differently-shaped guess.

function monthRange(month: number, year: number): { from: string; to: string; fyStart: string } {
  const pad = (n: number) => String(n).padStart(2, '0')
  const lastDay = new Date(year, month, 0).getDate()
  return {
    from: `${year}-${pad(month)}-01`,
    to: `${year}-${pad(month)}-${pad(lastDay)}`,
    fyStart: `${year}-01-01`,
  }
}

type AccRow = { code: string; name: string; type: string; sub_type: string | null; normal_balance: string; total_debit: number; total_credit: number }

function queryProfitLoss(db: Database.Database, companyId: string, from: string, to: string) {
  const rows = db.prepare(`
    SELECT a.code, a.name, a.type, a.sub_type, a.normal_balance,
      SUM(CASE WHEN jl.type = 'DEBIT'  THEN jl.amount ELSE 0 END) AS total_debit,
      SUM(CASE WHEN jl.type = 'CREDIT' THEN jl.amount ELSE 0 END) AS total_credit
    FROM journal_lines jl
    JOIN accounts a ON a.id = jl.account_id
    JOIN journal_entries je ON je.id = jl.entry_id
    WHERE je.company_id = ? AND je.date BETWEEN ? AND ? AND a.type IN ('INCOME','EXPENSE')
    GROUP BY a.id ORDER BY a.code
  `).all(companyId, from, to) as AccRow[]

  const income: { code: string; name: string; amount: number }[] = []
  const expenses: { code: string; name: string; amount: number }[] = []
  let totalIncome = 0, totalExpenses = 0

  for (const r of rows) {
    if (r.type === 'INCOME') {
      const amt = r.total_credit - r.total_debit
      if (amt !== 0) { income.push({ code: r.code, name: r.name, amount: amt }); totalIncome += amt }
    } else {
      const amt = r.total_debit - r.total_credit
      if (amt !== 0) { expenses.push({ code: r.code, name: r.name, amount: amt }); totalExpenses += amt }
    }
  }

  return { income, totalIncome, expenses, totalExpenses, netIncome: totalIncome - totalExpenses }
}

// Indonesian corporate income tax (PPh Badan) is not a single flat rate — it depends on
// entity type and annual turnover, and requires fiscal reconciliation (koreksi fiskal)
// this app doesn't perform. Rather than guess, the company picks the applicable scheme
// and this only produces a simplified estimate for management reporting.
const PPH_SCHEME_LABEL: Record<string, string> = {
  UMKM_FINAL_0_5: 'PPh Final UMKM 0,5% dari omzet (PP 55/2022 jo. PP 20/2026)',
  NORMAL_11: 'PPh Badan dgn fasilitas Ps. 31E UU PPh (11%)',
  NORMAL_22: 'PPh Badan tarif umum Ps. 17(1)(b) UU PPh (22%)',
}

function computePph(scheme: string | null | undefined, totalIncome: number, pretaxIncome: number): { amount: number; label: string | null } {
  switch (scheme) {
    case 'UMKM_FINAL_0_5':
      // Final tax is due on gross turnover regardless of whether the period shows a profit or loss.
      return { amount: totalIncome > 0 ? Math.round(totalIncome * 0.005) : 0, label: PPH_SCHEME_LABEL.UMKM_FINAL_0_5 }
    case 'NORMAL_11':
      return { amount: pretaxIncome > 0 ? Math.round(pretaxIncome * 0.11) : 0, label: PPH_SCHEME_LABEL.NORMAL_11 }
    case 'NORMAL_22':
      return { amount: pretaxIncome > 0 ? Math.round(pretaxIncome * 0.22) : 0, label: PPH_SCHEME_LABEL.NORMAL_22 }
    default:
      // 'NONE' (perseorangan/UD — taxed as personal income, out of scope) or unset.
      return { amount: 0, label: null }
  }
}

// Current vs non-current is inferred from accounts.sub_type when set
// ('CURRENT' / 'NON_CURRENT'), otherwise from the seed COA's own coding
// convention (…-1xxx = current, …-2xxx = non-current). Not authoritative —
// accounts created with a different numbering scheme will default to current.
function isNonCurrent(code: string, subType: string | null): boolean {
  const st = (subType ?? '').toUpperCase()
  if (st.includes('NON')) return true
  if (st.includes('CURRENT')) return false
  return (code.split('-')[1] ?? '').startsWith('2')
}

function queryBalanceSheet(db: Database.Database, companyId: string, asOf: string, fyStart: string, pphScheme?: string | null) {
  const rows = db.prepare(`
    SELECT a.code, a.name, a.type, a.sub_type, a.normal_balance,
      SUM(CASE WHEN jl.type = 'DEBIT'  THEN jl.amount ELSE 0 END) AS total_debit,
      SUM(CASE WHEN jl.type = 'CREDIT' THEN jl.amount ELSE 0 END) AS total_credit
    FROM journal_lines jl
    JOIN accounts a ON a.id = jl.account_id
    JOIN journal_entries je ON je.id = jl.entry_id
    WHERE je.company_id = ? AND je.date <= ? AND a.type IN ('ASSET','LIABILITY','EQUITY')
    GROUP BY a.id ORDER BY a.code
  `).all(companyId, asOf) as AccRow[]

  const currentAssets: { code: string; name: string; amount: number }[] = []
  const nonCurrentAssets: { code: string; name: string; amount: number }[] = []
  const currentLiabilities: { code: string; name: string; amount: number }[] = []
  const nonCurrentLiabilities: { code: string; name: string; amount: number }[] = []
  const equity: { code?: string; name: string; amount: number }[] = []

  for (const r of rows) {
    const balance = r.normal_balance === 'DEBIT' ? r.total_debit - r.total_credit : r.total_credit - r.total_debit
    if (balance === 0) continue
    const entry = { code: r.code, name: r.name, amount: balance }
    if (r.type === 'ASSET') {
      (isNonCurrent(r.code, r.sub_type) ? nonCurrentAssets : currentAssets).push(entry)
    } else if (r.type === 'LIABILITY') {
      (isNonCurrent(r.code, r.sub_type) ? nonCurrentLiabilities : currentLiabilities).push(entry)
    } else {
      equity.push(entry)
    }
  }

  const ytdPl = queryProfitLoss(db, companyId, fyStart, asOf)
  const pph = computePph(pphScheme, ytdPl.totalIncome, ytdPl.netIncome)
  const netIncomeAfterTax = ytdPl.netIncome - pph.amount
  if (netIncomeAfterTax !== 0) equity.push({ name: 'Laba (Rugi) Tahun Berjalan', amount: netIncomeAfterTax })

  const totalCurrentAssets = currentAssets.reduce((s, a) => s + a.amount, 0)
  const totalNonCurrentAssets = nonCurrentAssets.reduce((s, a) => s + a.amount, 0)
  const totalCurrentLiabilities = currentLiabilities.reduce((s, a) => s + a.amount, 0)
  const totalNonCurrentLiabilities = nonCurrentLiabilities.reduce((s, a) => s + a.amount, 0)
  const totalEquity = equity.reduce((s, a) => s + a.amount, 0)
  const totalAssets = totalCurrentAssets + totalNonCurrentAssets
  const totalLiabilities = totalCurrentLiabilities + totalNonCurrentLiabilities

  return {
    currentAssets, totalCurrentAssets, nonCurrentAssets, totalNonCurrentAssets, totalAssets,
    currentLiabilities, totalCurrentLiabilities, nonCurrentLiabilities, totalNonCurrentLiabilities, totalLiabilities,
    equity, totalEquity,
    totalLiabilitiesEquity: totalLiabilities + totalEquity,
  }
}

function queryTrialBalanceRows(db: Database.Database, companyId: string, from: string, to: string) {
  const rows = db.prepare(`
    SELECT a.code, a.name, a.type, a.normal_balance,
      SUM(CASE WHEN jl.type = 'DEBIT'  THEN jl.amount ELSE 0 END) AS total_debit,
      SUM(CASE WHEN jl.type = 'CREDIT' THEN jl.amount ELSE 0 END) AS total_credit
    FROM journal_lines jl
    JOIN accounts a ON a.id = jl.account_id
    JOIN journal_entries je ON je.id = jl.entry_id
    WHERE je.company_id = ? AND je.date BETWEEN ? AND ?
    GROUP BY a.id ORDER BY a.code
  `).all(companyId, from, to) as AccRow[]

  return rows
    .map(r => {
      const net = r.total_debit - r.total_credit
      return { code: r.code, name: r.name, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 }
    })
    .filter(r => r.debit !== 0 || r.credit !== 0)
}

// ── CaLK sheet ───────────────────────────────────────────────────────────────

function buildCalk(wb: ExcelJS.Workbook, sheetName: string, companyName: string, reportTitle: string, period: string) {
  const sheet = newSheet(wb, sheetName, [95])

  const title = (text: string, font: Partial<ExcelJS.Font>) => {
    const row = sheet.addRow([text])
    row.getCell(1).font = font
  }
  title(companyName, { bold: true, size: 13, color: { argb: COLOR.brand } })
  title('CATATAN ATAS LAPORAN KEUANGAN (CaLK)', { bold: true, size: 11 })
  title(reportTitle, { size: 10, color: { argb: COLOR.textMuted } })
  title(`Periode: ${period}`, { size: 10, italic: true, color: { argb: COLOR.textMuted } })
  sheet.addRow([])

  const heading = (text: string) => {
    const row = sheet.addRow([text])
    row.getCell(1).font = { bold: true, color: { argb: COLOR.brand } }
    row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.brandLight } }
  }
  const body = (text: string) => sheet.addRow(['  ' + text]).getCell(1).alignment = { indent: 1, wrapText: true }

  heading('1. GAMBARAN UMUM PERUSAHAAN')
  body('Perusahaan didirikan berdasarkan akta pendirian yang sah dan bergerak di bidang usaha sesuai')
  body('dengan anggaran dasar perusahaan. Laporan keuangan ini disusun sesuai dengan Standar')
  body('Akuntansi Keuangan (SAK) yang berlaku di Indonesia.')
  sheet.addRow([])

  heading('2. IKHTISAR KEBIJAKAN AKUNTANSI SIGNIFIKAN')
  body('a. Dasar Penyusunan Laporan Keuangan')
  body('   Laporan keuangan disusun berdasarkan konsep biaya historis (historical cost) dan menggunakan')
  body('   dasar akrual (accrual basis), kecuali untuk laporan arus kas yang menggunakan dasar kas.')
  body('b. Pengakuan Pendapatan')
  body('   Pendapatan diakui pada saat jasa telah diselesaikan atau barang telah diserahkan kepada')
  body('   pelanggan dan jumlahnya dapat diukur secara andal.')
  body('c. Pengakuan Beban')
  body('   Beban diakui pada saat terjadinya (accrual basis) dan dicocokkan dengan pendapatan yang')
  body('   dihasilkan pada periode yang sama.')
  body('d. Aset Tetap & Penyusutan')
  body('   Aset tetap dicatat berdasarkan biaya perolehan dikurangi akumulasi penyusutan, disusutkan')
  body('   dengan metode garis lurus (straight-line method).')
  body('e. Piutang Usaha')
  body('   Piutang usaha diakui sebesar nilai nominal. Penyisihan piutang tak tertagih dibentuk')
  body('   berdasarkan analisis umur piutang dan estimasi manajemen.')
  body('f. Persediaan')
  body('   Persediaan dinilai berdasarkan harga perolehan atau nilai realisasi bersih, mana yang lebih')
  body('   rendah, menggunakan metode FIFO (First In First Out).')
  sheet.addRow([])

  heading('3. PENJELASAN POS-POS LAPORAN KEUANGAN')
  body('Penjelasan rinci mengenai pos-pos material dalam laporan keuangan disajikan sebagai bagian')
  body('dari catatan ini. Manajemen bertanggung jawab atas penyusunan dan penyajian wajar laporan')
  body('keuangan sesuai dengan SAK yang berlaku.')
  sheet.addRow([])

  heading('4. PERISTIWA SETELAH TANGGAL NERACA')
  body('Tidak ada peristiwa signifikan yang terjadi setelah tanggal neraca yang memerlukan penyesuaian')
  body('atau pengungkapan dalam laporan keuangan ini.')
  sheet.addRow([])

  heading('5. INFORMASI LAINNYA')
  body('Laporan keuangan ini telah disetujui oleh manajemen untuk diterbitkan.')
  body('Tanggal penyusunan: ' + new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }))

  return sheet
}

// ── Laba Rugi ────────────────────────────────────────────────────────────────

function buildProfitLoss(wb: ExcelJS.Workbook, sheetName: string, companyName: string, period: string, data: {
  income: { code: string; name: string; amount: number }[]
  totalIncome: number
  expenses: { code: string; name: string; amount: number }[]
  totalExpenses: number
  netIncome: number
  pph: { amount: number; label: string | null }
}) {
  const sheet = newSheet(wb, sheetName, [50, 12, 20])
  addTitleBlock(sheet, 3, companyName, 'LAPORAN LABA RUGI', `Periode: ${period}`, '(Dalam Rupiah)')
  addColumnHeaders(sheet, ['Uraian', 'Catatan', 'Jumlah (Rp)'])

  addSection(sheet, 'PENDAPATAN', 3)
  data.income.forEach(i => addItem(sheet, `${i.code} — ${i.name}`, [null, i.amount]))
  addSubtotal(sheet, 'TOTAL PENDAPATAN', [data.totalIncome], 2)

  addSection(sheet, 'BEBAN USAHA', 3)
  data.expenses.forEach(e => addItem(sheet, `${e.code} — ${e.name}`, [null, e.amount]))
  addSubtotal(sheet, 'TOTAL BEBAN USAHA', [data.totalExpenses], 2)

  const grossProfit = data.totalIncome - data.totalExpenses
  addSubtotal(sheet, 'LABA (RUGI) KOTOR', [grossProfit], 2)
  sheet.addRow([])

  addSubtotal(sheet, 'LABA (RUGI) SEBELUM PAJAK', [data.netIncome], 2)
  if (data.pph.label) {
    addItem(sheet, `Estimasi Pajak Penghasilan Badan — ${data.pph.label}`, [null, data.pph.amount], 1)
  } else {
    const row = sheet.addRow(['⚠ Skema PPh Badan belum diatur — atur di menu Perusahaan agar estimasi pajak tampil'])
    sheet.mergeCells(row.number, 1, row.number, 3)
    row.getCell(1).font = { italic: true, color: { argb: 'FFB7770D' } }
  }
  addGrandTotal(sheet, 'LABA (RUGI) BERSIH', [data.netIncome - data.pph.amount], 2)

  sheet.addRow([])
  const noteRow = sheet.addRow(['Catatan: estimasi internal berdasarkan skema pajak yang dipilih, belum memperhitungkan koreksi fiskal — bukan pengganti perhitungan SPT Tahunan PPh Badan resmi.'])
  sheet.mergeCells(noteRow.number, 1, noteRow.number, 3)
  noteRow.getCell(1).font = { size: 9, italic: true, color: { argb: COLOR.textMuted } }
  noteRow.getCell(1).alignment = { wrapText: true }
  noteRow.height = 26

  return sheet
}

// ── Neraca ───────────────────────────────────────────────────────────────────

function buildBalanceSheet(wb: ExcelJS.Workbook, sheetName: string, companyName: string, period: string, data: {
  currentAssets: { code: string; name: string; amount: number }[]
  totalCurrentAssets: number
  nonCurrentAssets: { code: string; name: string; amount: number }[]
  totalNonCurrentAssets: number
  totalAssets: number
  currentLiabilities: { code: string; name: string; amount: number }[]
  totalCurrentLiabilities: number
  nonCurrentLiabilities: { code: string; name: string; amount: number }[]
  totalNonCurrentLiabilities: number
  totalLiabilities: number
  equity: { code?: string; name: string; amount: number }[]
  totalEquity: number
  totalLiabilitiesEquity: number
}) {
  const sheet = newSheet(wb, sheetName, [50, 12, 20])
  addTitleBlock(sheet, 3, companyName, 'LAPORAN NERACA (POSISI KEUANGAN)', `Per Tanggal: ${period}`, '(Dalam Rupiah)')
  addColumnHeaders(sheet, ['Uraian', 'Catatan', 'Jumlah (Rp)'])

  addSection(sheet, 'ASET', 3)
  addItem(sheet, 'Aset Lancar', [], 1)
  data.currentAssets.forEach(a => addItem(sheet, `${a.code} — ${a.name}`, [null, a.amount]))
  addSubtotal(sheet, 'Jumlah Aset Lancar', [data.totalCurrentAssets], 2)

  addItem(sheet, 'Aset Tidak Lancar', [], 1)
  data.nonCurrentAssets.forEach(a => addItem(sheet, `${a.code} — ${a.name}`, [null, a.amount]))
  addSubtotal(sheet, 'Jumlah Aset Tidak Lancar', [data.totalNonCurrentAssets], 2)
  addGrandTotal(sheet, 'TOTAL ASET', [data.totalAssets], 2)
  sheet.addRow([])

  addSection(sheet, 'LIABILITAS DAN EKUITAS', 3)
  addItem(sheet, 'Liabilitas Jangka Pendek', [], 1)
  data.currentLiabilities.forEach(l => addItem(sheet, `${l.code} — ${l.name}`, [null, l.amount]))
  addSubtotal(sheet, 'Jumlah Liabilitas Jangka Pendek', [data.totalCurrentLiabilities], 2)

  addItem(sheet, 'Liabilitas Jangka Panjang', [], 1)
  data.nonCurrentLiabilities.forEach(l => addItem(sheet, `${l.code} — ${l.name}`, [null, l.amount]))
  addSubtotal(sheet, 'Jumlah Liabilitas Jangka Panjang', [data.totalNonCurrentLiabilities], 2)
  addSubtotal(sheet, 'TOTAL LIABILITAS', [data.totalLiabilities], 2)
  sheet.addRow([])

  addItem(sheet, 'Ekuitas', [], 1)
  data.equity.forEach(e => addItem(sheet, `${e.code ? e.code + ' — ' : ''}${e.name}`, [null, e.amount]))
  addSubtotal(sheet, 'TOTAL EKUITAS', [data.totalEquity], 2)
  sheet.addRow([])
  addGrandTotal(sheet, 'TOTAL LIABILITAS DAN EKUITAS', [data.totalLiabilitiesEquity], 2)

  return sheet
}

// ── Arus Kas ─────────────────────────────────────────────────────────────────

function buildCashFlow(wb: ExcelJS.Workbook, sheetName: string, companyName: string, period: string, data: {
  operating: { name: string; amount: number }[]
  totalOperating: number
  investing: { name: string; amount: number }[]
  totalInvesting: number
  financing: { name: string; amount: number }[]
  totalFinancing: number
  netChange: number
  openingBalance: number
  closingBalance: number
}) {
  const sheet = newSheet(wb, sheetName, [54, 12, 20])
  addTitleBlock(sheet, 3, companyName, 'LAPORAN ARUS KAS', `Periode: ${period}`, '(Metode Tidak Langsung — Dalam Rupiah)')
  addColumnHeaders(sheet, ['Uraian', '', 'Jumlah (Rp)'])

  addSection(sheet, 'I. ARUS KAS DARI AKTIVITAS OPERASI', 3)
  data.operating.forEach(o => addItem(sheet, o.name, [null, o.amount]))
  addSubtotal(sheet, 'Kas Bersih dari Aktivitas Operasi', [data.totalOperating], 2)

  addSection(sheet, 'II. ARUS KAS DARI AKTIVITAS INVESTASI', 3)
  data.investing.forEach(i => addItem(sheet, i.name, [null, i.amount]))
  addSubtotal(sheet, 'Kas Bersih dari Aktivitas Investasi', [data.totalInvesting], 2)

  addSection(sheet, 'III. ARUS KAS DARI AKTIVITAS PENDANAAN', 3)
  data.financing.forEach(f => addItem(sheet, f.name, [null, f.amount]))
  addSubtotal(sheet, 'Kas Bersih dari Aktivitas Pendanaan', [data.totalFinancing], 2)
  sheet.addRow([])

  addSubtotal(sheet, 'KENAIKAN (PENURUNAN) KAS BERSIH', [data.netChange], 2)
  addItem(sheet, 'Saldo Kas Awal Periode', [null, data.openingBalance], 1)
  addGrandTotal(sheet, 'SALDO KAS AKHIR PERIODE', [data.closingBalance], 2)

  return sheet
}

// ── Trial Balance ─────────────────────────────────────────────────────────────

function buildTrialBalance(wb: ExcelJS.Workbook, sheetName: string, companyName: string, period: string, rows_data: {
  code: string; name: string; debit: number; credit: number
}[]) {
  const totalDebit  = rows_data.reduce((s, r) => s + r.debit, 0)
  const totalCredit = rows_data.reduce((s, r) => s + r.credit, 0)

  const sheet = newSheet(wb, sheetName, [16, 42, 20, 20])
  addTitleBlock(sheet, 4, companyName, 'NERACA SALDO (TRIAL BALANCE)', `Periode: ${period}`, '(Dalam Rupiah)')
  addColumnHeaders(sheet, ['Kode Akun', 'Nama Akun', 'Debit (Rp)', 'Kredit (Rp)'])

  const TYPE_LABEL: Record<string, string> = { '1': 'ASET', '2': 'KEWAJIBAN', '3': 'EKUITAS', '4': 'PENDAPATAN', '5': 'BEBAN' }
  let lastType = ''
  for (const r of rows_data) {
    const typeKey = TYPE_LABEL[r.code[0]] ?? ''
    if (typeKey !== lastType) { addSection(sheet, typeKey, 4); lastType = typeKey }
    const row = sheet.addRow([r.code, r.name, r.debit || null, r.credit || null])
    row.getCell(1).font = { color: { argb: COLOR.brand } }
    for (const c of [3, 4]) {
      const cell = row.getCell(c)
      if (typeof cell.value === 'number') { cell.numFmt = CURRENCY_FMT; cell.alignment = { horizontal: 'right' } }
    }
  }
  sheet.addRow([])
  addGrandTotal(sheet, 'TOTAL', [totalDebit, totalCredit], 2)

  return sheet
}

// ── Aging Piutang ─────────────────────────────────────────────────────────────

function buildAging(wb: ExcelJS.Workbook, sheetName: string, companyName: string, period: string, data: {
  receivables: { customer: string; invoice: string; date: string; due: string; amount: number; daysOverdue: number; current: number; d1_30: number; d31_60: number; d61_90: number; d90plus: number }[]
  totalCurrent: number; totalD1_30: number; totalD31_60: number; totalD61_90: number; totalD90Plus: number; grandTotal: number
}) {
  const sheet = newSheet(wb, sheetName, [26, 16, 13, 13, 15, 20, 15, 15, 15, 15])
  addTitleBlock(sheet, 10, companyName, 'LAPORAN AGING PIUTANG USAHA', `Per Tanggal: ${period}`, '(Dalam Rupiah)')
  addColumnHeaders(sheet, ['Pelanggan', 'No. Invoice', 'Tgl Invoice', 'Jatuh Tempo', 'Hari Jatuh Tempo', 'Belum Jatuh Tempo', '1-30 Hari', '31-60 Hari', '61-90 Hari', '> 90 Hari'])

  data.receivables.forEach(r => {
    const row = sheet.addRow([
      r.customer, r.invoice, r.date, r.due, r.daysOverdue > 0 ? r.daysOverdue : 0,
      r.current || null, r.d1_30 || null, r.d31_60 || null, r.d61_90 || null, r.d90plus || null,
    ])
    for (const c of [6, 7, 8, 9, 10]) {
      const cell = row.getCell(c)
      if (typeof cell.value === 'number') { cell.numFmt = CURRENCY_FMT; cell.alignment = { horizontal: 'right' } }
    }
  })
  sheet.addRow([])
  addSubtotal(sheet, 'TOTAL', [null, null, null, data.totalCurrent, data.totalD1_30, data.totalD31_60, data.totalD61_90, data.totalD90Plus], 5)
  addGrandTotal(sheet, 'Grand Total Piutang', [null, null, null, null, data.grandTotal], 5)

  return sheet
}

// ── Perubahan Modal ───────────────────────────────────────────────────────────

function buildEquityChanges(wb: ExcelJS.Workbook, sheetName: string, companyName: string, period: string, data: {
  openingRetained: number; netIncome: number; dividends: number; closingRetained: number; totalEquity: number
}) {
  const sheet = newSheet(wb, sheetName, [50, 12, 20])
  addTitleBlock(sheet, 3, companyName, 'LAPORAN PERUBAHAN EKUITAS (MODAL)', `Periode: ${period}`, '(Dalam Rupiah)')
  addColumnHeaders(sheet, ['Uraian', '', 'Jumlah (Rp)'])

  addItem(sheet, 'Saldo Laba Ditahan Awal Periode', [null, data.openingRetained], 1)
  addItem(sheet, 'Laba (Rugi) Bersih Periode Berjalan', [null, data.netIncome], 1)
  addItem(sheet, 'Dividen yang Diumumkan', [null, data.dividends < 0 ? data.dividends : -data.dividends], 1)
  addSubtotal(sheet, 'Saldo Laba Ditahan Akhir Periode', [data.closingRetained], 2)
  addItem(sheet, 'Modal Disetor', [null, data.totalEquity - data.closingRetained], 1)
  addGrandTotal(sheet, 'TOTAL EKUITAS', [data.totalEquity], 2)

  return sheet
}

// ── Mock data fallbacks ───────────────────────────────────────────────────────
// Only kept for report types whose data model doesn't exist yet (see note above).

const MOCK_CF = {
  operating: [
    { name: 'Penerimaan dari pelanggan', amount: 15000000 },
    { name: 'Pembayaran kepada karyawan', amount: -32000000 },
    { name: 'Pembayaran beban sewa', amount: -4500000 },
    { name: 'Pembayaran beban listrik & air', amount: -1000000 },
    { name: 'Penerimaan bunga bank', amount: 250000 },
  ],
  totalOperating: -22250000,
  investing: [
    { name: 'Pembelian peralatan kantor', amount: -8500000 },
  ],
  totalInvesting: -8500000,
  financing: [
    { name: 'Penerimaan modal dari pemilik', amount: 0 },
  ],
  totalFinancing: 0,
  netChange: -30750000,
  openingBalance: 100000000,
  closingBalance: 69250000,
}

const MOCK_AGING_DATA = {
  receivables: [
    { customer: 'PT Berkah Jaya',      invoice: 'INV-2025-001', date: '2025-01-15', due: '2025-02-14', amount: 25000000, daysOverdue: 0,   current: 25000000, d1_30: 0,       d31_60: 0,       d61_90: 0,        d90plus: 0 },
    { customer: 'CV Sukses Mandiri',   invoice: 'INV-2024-098', date: '2024-11-20', due: '2024-12-20', amount: 8500000,  daysOverdue: 42,  current: 0,        d1_30: 0,       d31_60: 8500000, d61_90: 0,        d90plus: 0 },
    { customer: 'PT Karya Utama',      invoice: 'INV-2024-087', date: '2024-10-05', due: '2024-11-04', amount: 12000000, daysOverdue: 87,  current: 0,        d1_30: 0,       d31_60: 0,       d61_90: 12000000, d90plus: 0 },
    { customer: 'UD Makmur Sejahtera', invoice: 'INV-2024-071', date: '2024-09-01', due: '2024-10-01', amount: 5750000,  daysOverdue: 121, current: 0,        d1_30: 0,       d31_60: 0,       d61_90: 0,        d90plus: 5750000 },
  ],
  totalCurrent: 25000000, totalD1_30: 0, totalD31_60: 8500000, totalD61_90: 12000000, totalD90Plus: 5750000, grandTotal: 51250000,
}

// ── IPC handlers ──────────────────────────────────────────────────────────────

export function registerReportHandlers() {
  const db = () => getDb()

  ipcMain.handle('reports:history-list', (_e, companyId: string) => {
    return db()
      .prepare('SELECT * FROM report_history WHERE company_id = ? ORDER BY generated_at DESC')
      .all(companyId)
  })

  ipcMain.handle('reports:history-add', (_e, row: Record<string, unknown>) => {
    const now = new Date().toISOString()
    db().prepare(`
      INSERT INTO report_history (id, company_id, report_type, period_label, file_name, file_path, generated_at, sent_to_email)
      VALUES (@id, @company_id, @report_type, @period_label, @file_name, @file_path, @generated_at, @sent_to_email)
    `).run({ ...row, generated_at: (row.generated_at as string | undefined) ?? now })
    return { ok: true }
  })

  ipcMain.handle('reports:pl', (_e, companyId: string, from: string, to: string) => {
    return db().prepare(`
      SELECT a.type, a.code, a.name,
        SUM(CASE WHEN jl.type = 'DEBIT'  THEN jl.amount ELSE 0 END) AS total_debit,
        SUM(CASE WHEN jl.type = 'CREDIT' THEN jl.amount ELSE 0 END) AS total_credit
      FROM journal_lines jl
      JOIN accounts a ON a.id = jl.account_id
      JOIN journal_entries je ON je.id = jl.entry_id
      WHERE je.company_id = ? AND je.date BETWEEN ? AND ? AND a.type IN ('INCOME','EXPENSE')
      GROUP BY a.id
      ORDER BY a.code
    `).all(companyId, from, to)
  })

  ipcMain.handle('reports:trial-balance', (_e, companyId: string, from: string, to: string) => {
    return db().prepare(`
      SELECT a.code, a.name, a.type, a.normal_balance,
        SUM(CASE WHEN jl.type = 'DEBIT'  THEN jl.amount ELSE 0 END) AS total_debit,
        SUM(CASE WHEN jl.type = 'CREDIT' THEN jl.amount ELSE 0 END) AS total_credit
      FROM journal_lines jl
      JOIN accounts a ON a.id = jl.account_id
      JOIN journal_entries je ON je.id = jl.entry_id
      WHERE je.company_id = ? AND je.date BETWEEN ? AND ?
      GROUP BY a.id
      ORDER BY a.code
    `).all(companyId, from, to)
  })

  // Structured real-data endpoints for the on-screen Reports tab (mirrors what reports:export writes to Excel).
  ipcMain.handle('reports:profit-loss', (_e, companyId: string, month: number, year: number) => {
    const { from, to } = monthRange(month, year)
    const pl = queryProfitLoss(db(), companyId, from, to)
    const company = db().prepare('SELECT pph_scheme FROM companies WHERE id = ?').get(companyId) as { pph_scheme: string | null } | undefined
    const pph = computePph(company?.pph_scheme, pl.totalIncome, pl.netIncome)
    return { ...pl, pph }
  })

  ipcMain.handle('reports:balance-sheet', (_e, companyId: string, month: number, year: number) => {
    const { to, fyStart } = monthRange(month, year)
    const company = db().prepare('SELECT pph_scheme FROM companies WHERE id = ?').get(companyId) as { pph_scheme: string | null } | undefined
    return queryBalanceSheet(db(), companyId, to, fyStart, company?.pph_scheme)
  })

  ipcMain.handle('reports:trial-balance-summary', (_e, companyId: string, month: number, year: number) => {
    const { from, to } = monthRange(month, year)
    return queryTrialBalanceRows(db(), companyId, from, to)
  })

  ipcMain.handle('reports:export', async (_e, companyId: string, reportType: string, periodLabel: string, month?: number, year?: number) => {
    // Look up company name + tax scheme for header / PPh estimate
    const company = db().prepare('SELECT name, pph_scheme FROM companies WHERE id = ?').get(companyId) as { name: string; pph_scheme: string | null } | undefined
    const companyName = company?.name ?? 'Perusahaan'
    const pphScheme = company?.pph_scheme ?? null

    const now = new Date()
    const { from, to, fyStart } = monthRange(month ?? now.getMonth() + 1, year ?? now.getFullYear())

    const wb = new ExcelJS.Workbook()
    wb.creator = 'Ledgr'
    wb.created = now

    // Computed lazily below so we only run the queries a report type actually needs.
    let plData: ReturnType<typeof queryProfitLoss> | null = null
    let bsData: ReturnType<typeof queryBalanceSheet> | null = null

    switch (reportType) {
      case 'PROFIT_LOSS': {
        plData = queryProfitLoss(db(), companyId, from, to)
        const pph = computePph(pphScheme, plData.totalIncome, plData.netIncome)
        buildProfitLoss(wb, 'Laba Rugi', companyName, periodLabel, { ...plData, pph })
        buildCalk(wb, 'CaLK', companyName, 'Laporan Laba Rugi', periodLabel)
        break
      }
      case 'BALANCE_SHEET': {
        bsData = queryBalanceSheet(db(), companyId, to, fyStart, pphScheme)
        buildBalanceSheet(wb, 'Neraca', companyName, periodLabel, bsData)
        buildCalk(wb, 'CaLK', companyName, 'Laporan Neraca', periodLabel)
        break
      }
      case 'CASH_FLOW': {
        // No operating/investing/financing tagging in the schema yet — placeholder data.
        buildCashFlow(wb, 'Arus Kas', companyName, periodLabel, MOCK_CF)
        buildCalk(wb, 'CaLK', companyName, 'Laporan Arus Kas', periodLabel)
        break
      }
      case 'TRIAL_BALANCE': {
        const rows = queryTrialBalanceRows(db(), companyId, from, to)
        buildTrialBalance(wb, 'Neraca Saldo', companyName, periodLabel, rows)
        break
      }
      case 'AGING': {
        // No AR/invoice sub-ledger in the schema yet — placeholder data.
        buildAging(wb, 'Aging Piutang', companyName, periodLabel, MOCK_AGING_DATA)
        break
      }
      case 'LEDGER': {
        // Buku Besar — account-level summary for the period
        const rows = queryTrialBalanceRows(db(), companyId, from, to)
        buildTrialBalance(wb, 'Ringkasan Akun', companyName, periodLabel, rows)
        buildCalk(wb, 'CaLK', companyName, 'Buku Besar', periodLabel)
        break
      }
      default: {
        const rows = queryTrialBalanceRows(db(), companyId, from, to)
        buildTrialBalance(wb, 'Laporan', companyName, periodLabel, rows)
        break
      }
    }

    // Always append equity changes as a bonus sheet for P&L and Balance Sheet
    if (reportType === 'PROFIT_LOSS' || reportType === 'BALANCE_SHEET') {
      const pl = plData ?? queryProfitLoss(db(), companyId, fyStart, to)
      const pph = computePph(pphScheme, pl.totalIncome, pl.netIncome)
      const netIncomeAfterTax = pl.netIncome - pph.amount
      const totalEquity = bsData?.totalEquity ?? queryBalanceSheet(db(), companyId, to, fyStart, pphScheme).totalEquity
      buildEquityChanges(wb, 'Perubahan Modal', companyName, periodLabel, {
        openingRetained: totalEquity - netIncomeAfterTax,
        netIncome: netIncomeAfterTax,
        dividends: 0,
        closingRetained: totalEquity,
        totalEquity,
      })
    }

    const typeLabels: Record<string, string> = {
      PROFIT_LOSS: 'LabaRugi', BALANCE_SHEET: 'Neraca', CASH_FLOW: 'ArusKas',
      TRIAL_BALANCE: 'NercSaldo', AGING: 'Aging', LEDGER: 'BukuBesar',
    }
    const slug = periodLabel.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_]/g, '')
    const defaultName = `${typeLabels[reportType] ?? reportType}_${slug}.xlsx`

    const { filePath, canceled } = await dialog.showSaveDialog({
      title: 'Simpan Laporan',
      defaultPath: defaultName,
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    })

    if (canceled || !filePath) return { ok: false }

    const buf = await wb.xlsx.writeBuffer()
    fs.writeFileSync(filePath, Buffer.from(buf))

    db().prepare(`
      INSERT INTO report_history (id, company_id, report_type, period_label, file_name, file_path, period_month, period_year, generated_at)
      VALUES (@id, @company_id, @report_type, @period_label, @file_name, @file_path, @period_month, @period_year, datetime('now'))
    `).run({
      id: randomUUID(),
      company_id: companyId,
      report_type: reportType,
      period_label: periodLabel,
      file_name: path.basename(filePath),
      file_path: filePath,
      period_month: month ?? now.getMonth() + 1,
      period_year: year ?? now.getFullYear(),
    })

    return { ok: true, filePath }
  })
}
