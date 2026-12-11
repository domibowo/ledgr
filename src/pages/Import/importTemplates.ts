import * as XLSX from 'xlsx'
import type { ImportMode } from './index'

type Cell = string | number
const sheet = (rows: Cell[][], widths: number[]) => {
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = widths.map(wch => ({ wch }))
  return ws
}

/** The journal template's example rows start their description with this; the preview warns about rows that still do. */
export const EXAMPLE_MARKER = 'Contoh:'
export const isTemplateExample = (description: string) => description.trim().toLowerCase().startsWith(EXAMPLE_MARKER.toLowerCase())

const JOURNAL_HEADER = ['Tanggal', 'No. Jurnal', 'Keterangan', 'Kode Akun', 'Nama Akun', 'Debit', 'Kredit', 'Referensi']

// Two balanced example entries on accounts of the standard chart, so they import into a company that has it.
const journalRows = (today: string): Cell[][] => [
  JOURNAL_HEADER,
  [today, 'JE-CONTOH-1', `${EXAMPLE_MARKER} terima pembayaran jasa (hapus baris contoh sebelum import)`, '1-1002', 'Bank', 5000000, '', 'INV-001'],
  [today, 'JE-CONTOH-1', `${EXAMPLE_MARKER} terima pembayaran jasa (hapus baris contoh sebelum import)`, '4-1000', 'Pendapatan Jasa', '', 5000000, 'INV-001'],
  [today, 'JE-CONTOH-2', `${EXAMPLE_MARKER} bayar sewa kantor (hapus baris contoh sebelum import)`, '5-3000', 'Beban Sewa', 2000000, '', 'KWT-001'],
  [today, 'JE-CONTOH-2', `${EXAMPLE_MARKER} bayar sewa kantor (hapus baris contoh sebelum import)`, '1-1002', 'Bank', '', 2000000, 'KWT-001'],
]

const journalHelp: Cell[][] = [
  ['Petunjuk template import jurnal'],
  [''],
  ['Isi sheet "Jurnal". Hapus baris contoh, lalu isi baris Anda sendiri di bawah judul kolom. Baris yang keterangannya masih berawalan "Contoh:" ditandai Peringatan dan tidak diimpor.'],
  [''],
  ['Kolom', 'Isinya'],
  ['Tanggal', 'Tanggal transaksi, misalnya 2026-12-01 atau 01/12/2026. Sel tanggal Excel biasa juga bisa.'],
  ['No. Jurnal', 'Nomor entri. Baris dengan nomor yang sama menjadi satu entri. Kalau dikosongkan, baris dengan tanggal dan keterangan yang sama dianggap satu entri.'],
  ['Keterangan', 'Uraian transaksi. Wajib.'],
  ['Kode Akun / Nama Akun', 'Akun harus sudah ada di Daftar Akun perusahaan. Kode atau nama yang tidak dikenal membuat entrinya dilewati.'],
  ['Debit / Kredit', 'Angka, misalnya 1500000 atau 1.500.000,00. Isi salah satu per baris.'],
  ['Referensi', 'Opsional: nomor faktur atau bukti.'],
  [''],
  ['Aturan penting'],
  ['Satu entri harus seimbang: total Debit sama dengan total Kredit. Satu baris bermasalah membuat seluruh entrinya dilewati.'],
  ['Entri yang sudah ada di jurnal (tanggal, akun, dan jumlah sama) dilewati sebagai duplikat.'],
  ['Kode akun contoh memakai bagan akun standar Ledgr. Sesuaikan dengan akun perusahaan Anda.'],
]

const ACCOUNT_HEADER = ['Kode', 'Nama Akun', 'Tipe', 'Normal Balance', 'Aktif']
const accountRows: Cell[][] = [
  ACCOUNT_HEADER,
  ['1-1001', 'Kas', 'Aset', 'Debit', 'Ya'],
  ['1-2100', 'Akumulasi Penyusutan Peralatan', 'Aset', 'Kredit', 'Ya'],
  ['2-1000', 'Utang Usaha', 'Kewajiban', 'Kredit', 'Ya'],
  ['3-1000', 'Modal Pemilik', 'Ekuitas', 'Kredit', 'Ya'],
  ['4-1000', 'Pendapatan Jasa', 'Pendapatan', 'Kredit', 'Ya'],
  ['5-3000', 'Beban Sewa', 'Beban', 'Debit', 'Ya'],
]

const accountHelp: Cell[][] = [
  ['Petunjuk template import daftar akun'],
  [''],
  ['Isi sheet "Daftar Akun". Hapus baris contoh, lalu isi akun Anda sendiri di bawah judul kolom.'],
  [''],
  ['Kolom', 'Isinya'],
  ['Kode', 'Kode akun, unik dalam satu perusahaan. Wajib.'],
  ['Nama Akun', 'Nama akun. Wajib.'],
  ['Tipe', 'Aset, Kewajiban, Ekuitas, Pendapatan, atau Beban. Wajib.'],
  ['Normal Balance', 'Debit atau Kredit. Opsional: kalau kosong, Aset dan Beban berarti Debit, lainnya Kredit. Isi Kredit untuk akun lawan seperti Akumulasi Penyusutan.'],
  ['Aktif', 'Ya atau Tidak. Opsional: kalau kosong, akun aktif.'],
  [''],
  ['Aturan penting'],
  ['Akun dengan kode yang sudah ada di perusahaan ini dilewati, tidak ditimpa.'],
  ['Klasifikasi Khusus (Kas & Bank, Piutang Usaha, PPN, dan seterusnya) tidak ikut diimpor. Tandai di Buku Besar setelahnya.'],
]

/** A downloadable .xlsx: the data sheet first (the importer reads the first sheet), then the instructions. */
export function buildTemplateWorkbook(mode: ImportMode, today: string): XLSX.WorkBook {
  const wb = XLSX.utils.book_new()
  if (mode === 'journal') {
    XLSX.utils.book_append_sheet(wb, sheet(journalRows(today), [12, 14, 62, 11, 22, 14, 14, 12]), 'Jurnal')
    XLSX.utils.book_append_sheet(wb, sheet(journalHelp, [24, 110]), 'Petunjuk')
  } else {
    XLSX.utils.book_append_sheet(wb, sheet(accountRows, [12, 36, 14, 16, 8]), 'Daftar Akun')
    XLSX.utils.book_append_sheet(wb, sheet(accountHelp, [24, 110]), 'Petunjuk')
  }
  return wb
}

export const templateFileName = (mode: ImportMode) => (mode === 'journal' ? 'Template-Import-Jurnal.xlsx' : 'Template-Import-Daftar-Akun.xlsx')

/** Saves the template through the browser (the desktop app and the web edition both turn this into a normal download). */
export function downloadTemplate(mode: ImportMode, today: string): void {
  const bytes = XLSX.write(buildTemplateWorkbook(mode, today), { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = templateFileName(mode)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
