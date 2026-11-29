import { describe, expect, it } from 'vitest'
import { findDatesInLine, parseAmountToken, parseDocumentText } from './documentParser'

// Text as pdfjs extracts it from synthetic samples of the three document types.
const FAKTUR = [
  'Faktur Pajak', 'Kode dan Nomor Seri Faktur Pajak : 010.000-25.12345678', 'Pengusaha Kena Pajak',
  'Nama : PT SUMBER JAYA ABADI', 'Alamat : Jl. Merdeka No. 10, Jakarta Pusat', 'NPWP : 01.234.567.8-901.000',
  'Pembeli Barang Kena Pajak / Penerima Jasa Kena Pajak', 'Nama : PT MAJU BERSAMA INDONESIA',
  'Alamat : Jl. Sudirman No. 45, Jakarta Selatan', 'NPWP : 02.345.678.9-012.000',
  'No. Nama Barang Kena Pajak / Jasa Kena Pajak   Harga Jual / Penggantian / Uang Muka / Termin (',
  '1   000000 Jasa Konsultasi Manajemen   10.000.000,00',
  'Harga Jual / Penggantian / Uang Muka / Termin   10.000.000,00', 'Dikurangi Potongan Harga   0,00',
  'Dasar Pengenaan Pajak   10.000.000,00', 'Jumlah PPN (Pajak Pertambahan Nilai)   1.100.000,00',
  'Jumlah PPnBM (Pajak Penjualan atas Barang Mewah)   0,00', 'Jakarta, 15 Januari 2025',
]
const INVOICE = [
  'CV Berkah Jaya Mandiri', 'Jl. Gatot Subroto No. 12, Bandung', 'INVOICE', 'Invoice No: INV-2025-0042',
  'Tanggal: 15/01/2025', 'Jatuh Tempo: 14/02/2025', 'Kepada: PT Maju Bersama', 'Deskripsi   Qty   Harga   Jumlah',
  'Jasa Desain Logo   1   5.000.000   5.000.000', 'Subtotal   5.000.000', 'PPN 11%   550.000', 'Total Rp   5.550.000',
]
const STRUK = [
  'INDOMARET', 'Jl. Kemang Raya No. 8, Jakarta', '12/03/2025 14:32 KASIR: 02', 'AQUA 600ML 3 x 4.000   12.000',
  'ROTI TAWAR 1 x 18.500   18.500', 'KOPI SASET 5 x 3.000   15.000', 'TOTAL   45.500', 'TUNAI   50.000',
  'KEMBALI   4.500', 'Terima kasih atas kunjungan Anda',
]

describe('parseDocumentText — sample documents', () => {
  it('faktur pajak', () => {
    expect(parseDocumentText(FAKTUR)).toMatchObject({
      kind: 'faktur_pajak', date: '2025-01-15', number: '010.000-25.12345678',
      seller: { name: 'PT SUMBER JAYA ABADI', npwp: '01.234.567.8-901.000' },
      buyer: { name: 'PT MAJU BERSAMA INDONESIA', npwp: '02.345.678.9-012.000' },
      subtotal: 10_000_000, ppn: 1_100_000, total: 11_100_000, warnings: ['total_computed'],
    })
  })

  it('invoice', () => {
    expect(parseDocumentText(INVOICE)).toMatchObject({
      kind: 'invoice', date: '2025-01-15', number: 'INV-2025-0042',
      seller: { name: 'CV Berkah Jaya Mandiri' }, buyer: { name: 'PT Maju Bersama' },
      subtotal: 5_000_000, ppn: 550_000, total: 5_550_000, warnings: [],
    })
  })

  it('receipt', () => {
    expect(parseDocumentText(STRUK)).toMatchObject({
      kind: 'receipt', date: '2025-03-12', number: null, seller: { name: 'INDOMARET' },
      subtotal: 45_500, ppn: null, total: 45_500, warnings: [],
    })
  })

  it('garbage in → nothing guessed', () => {
    const r = parseDocumentText(['lorem ipsum', 'dolor sit amet'])
    expect(r).toMatchObject({ kind: 'unknown', date: null, dueDate: null, total: null })
    expect(r.warnings).toEqual(expect.arrayContaining(['date_not_found', 'total_not_found']))
  })
})

describe('parseDocumentText — due date', () => {
  const doc = (...extra: string[]) => parseDocumentText(['INVOICE', 'Invoice No: INV-1', 'Tanggal: 15/01/2025', ...extra, 'Total Rp   1.000.000'])

  it('reads an explicit "Jatuh Tempo" date', () => {
    expect(parseDocumentText(INVOICE).dueDate).toBe('2025-02-14')
  })

  it.each([
    ['Due Date: 28 February 2025', '2025-02-28'],
    ['Payment Due: 2025-03-01', '2025-03-01'],
    ['Batas Waktu Pembayaran: 01/03/2025', '2025-03-01'],
    ['Jatuh Tempo   20 Feb 2025', '2025-02-20'],
  ])('%s', (line, expected) => expect(doc(line).dueDate).toBe(expected))

  it('takes a date on the line right after a label that has none', () => {
    expect(doc('Jatuh Tempo', '14/02/2025').dueDate).toBe('2025-02-14')
  })

  it('does not take a long unrelated next line', () => {
    expect(doc('Jatuh Tempo', 'Pembayaran dilakukan sebelum tanggal 14/02/2025 melalui transfer bank').dueDate).toBeNull()
  })

  it('derives the date from relative terms', () => {
    expect(doc('Termin Pembayaran: 30 hari').dueDate).toBe('2025-02-14')
    expect(doc('Payment Terms: 14 days').dueDate).toBe('2025-01-29')
    expect(doc('Net 30').dueDate).toBe('2025-02-14')
    expect(doc('Jatuh tempo 7 hari').dueDate).toBe('2025-01-22')
    expect(doc('Terms: Net 45').dueDate).toBe('2025-03-01')
  })

  it('an explicit date wins over relative terms', () => {
    expect(doc('Net 30', 'Jatuh Tempo: 20/02/2025').dueDate).toBe('2025-02-20')
  })

  it('ignores a due date before the document date (misread)', () => {
    expect(doc('Jatuh Tempo: 10/01/2025').dueDate).toBeNull()
  })

  it('ignores absurd relative terms', () => {
    expect(doc('Net 999').dueDate).toBeNull()
    expect(doc('Termin 400 hari').dueDate).toBeNull()
  })

  it('does not mistake the faktur pajak "… / Uang Muka / Termin" column heading for terms', () => {
    expect(parseDocumentText(FAKTUR).dueDate).toBeNull()
  })

  it('does not treat a due-date line as the document date', () => {
    const r = parseDocumentText(['INVOICE', 'Jatuh Tempo: 14/02/2025', 'Tanggal: 15/01/2025', 'Total Rp 100.000'])
    expect(r.date).toBe('2025-01-15')
    expect(r.dueDate).toBe('2025-02-14')
  })

  it('no document date → relative terms cannot be resolved, explicit dates still work', () => {
    expect(parseDocumentText(['INVOICE', 'Net 30', 'Total Rp 100.000']).dueDate).toBeNull()
    expect(parseDocumentText(['INVOICE', 'Jatuh Tempo: 14/02/2025', 'Total Rp 100.000']).dueDate).toBe('2025-02-14')
  })

  it('a receipt without terms has no due date', () => {
    expect(parseDocumentText(STRUK).dueDate).toBeNull()
  })
})

describe('amounts and dates', () => {
  it.each([
    ['1.250.000,50', 1250000.5], ['1,250,000.50', 1250000.5], ['1250000', 1250000], ['1.250', 1250],
    ['Rp 45.500', 45500], ['-3.000', -3000],
  ])('parseAmountToken(%s)', (raw, expected) => expect(parseAmountToken(raw)).toBe(expected))

  it('parseAmountToken rejects non-numbers', () => {
    expect(parseAmountToken('abc')).toBeNull()
    expect(parseAmountToken('')).toBeNull()
  })

  it.each([
    ['15/01/2025', ['2025-01-15']], ['2025-01-15', ['2025-01-15']], ['15 Januari 2025', ['2025-01-15']],
    ['Jan 15, 2025', ['2025-01-15']], ['31/02/2025', []], ['15/01/25', ['2025-01-15']], ['01/13/2025', ['2025-01-13']],
  ])('findDatesInLine(%s)', (line, expected) => expect(findDatesInLine(line)).toEqual(expected))
})
