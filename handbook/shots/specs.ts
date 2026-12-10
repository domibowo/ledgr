import type { Page } from 'playwright'

/**
 * One screenshot. `marks` maps a key (used by <Shot labels={{ key: '…' }} />) to a CSS selector; each selector must
 * match, or `yarn handbook:shots` fails. Prefer `[data-guide="…"]`: those attributes are the app's own stable handles
 * for the guided tour, so a restyle does not break them.
 */
export type ShotSpec = {
  name: string
  /** A route from the sidebar (clicked, so the app is not reloaded) or any other path (navigated to). */
  route: string
  /** Runs after the page is open, before measuring, e.g. to open a form. */
  setup?: (page: Page) => Promise<void>
  marks: Record<string, string>
}

export const SPECS: ShotSpec[] = [
  {
    name: 'menu-utama', route: '/',
    setup: async page => { await page.getByRole('button', { name: 'Tahun Ini' }).click() },
    marks: { sidebar: '[data-guide="sidebar"]', company: '[data-guide="company"]', guide: '[data-guide="guide"]', prefs: '[data-guide="prefs"]' },
  },
  {
    name: 'jurnal-daftar', route: '/journal',
    marks: { cari: '[data-guide="journal-search"]', baru: '[data-guide="journal-new"]', status: 'th:has-text("Status")' },
  },
  {
    name: 'jurnal-form', route: '/journal',
    setup: async page => { await page.getByRole('button', { name: 'Jurnal Baru' }).click() },
    marks: {
      tanggal: 'main input[type="date"]',
      keterangan: 'input[placeholder="Deskripsi entri jurnal"]',
      baris: 'main table tbody tr:first-child',
      tambah: 'button:has-text("Tambah Baris")',
      simpan: 'button:text-is("Simpan")',
    },
  },
  {
    name: 'jurnal-berulang', route: '/recurring',
    marks: { tambah: 'button:text-is("Tambah")', semua: 'button:has-text("Buat semua sekarang")', satu: 'button:text-is("Buat sekarang")' },
  },
  {
    name: 'pengaturan-data-contoh', route: '/settings',
    marks: { judul: 'h3:has-text("Data Contoh"), h2:has-text("Data Contoh")', buat: 'button:text-is("Buat")' },
  },
  {
    name: 'import-excel', route: '/import',
    marks: { jurnal: 'button:has-text("Jurnal / Transaksi")', akun: 'button:has-text("Daftar Akun (CoA)")' },
  },
  {
    name: 'perusahaan', route: '/companies',
    marks: { tambah: 'button:has-text("Tambah Perusahaan")', edit: 'button:text-is("Edit")' },
  },
  {
    name: 'bagan-akun', route: '/ledger',
    marks: { cari: 'input[placeholder^="Cari berdasarkan kode"]', tambah: 'button:has-text("Tambah Akun")', saldo: 'th:has-text("Saldo Normal")' },
  },
  {
    name: 'piutang-utang', route: '/parties',
    marks: { tambah: 'button:has-text("Tambah Pihak")', pelanggan: 'button:text-is("Pelanggan")', piutang: 'th:has-text("Piutang")', utang: 'th:has-text("Utang")' },
  },
  {
    name: 'rekonsiliasi-bank', route: '/bank-reconciliation',
    marks: { impor: 'button:has-text("Import Rekening Koran")', cocok: 'button:has-text("Cocokkan Otomatis")' },
  },
  {
    name: 'pajak-dipotong', route: '/tax',
    // September 2026 is a month in which the sample company withheld PPh 23; November (the default) is empty.
    setup: async page => {
      await page.getByRole('button', { name: 'PPh Dipotong', exact: true }).click() // the tab may still be the previous shot's
      await page.locator('input[type="month"]').fill('2026-09')
      await page.locator('input[type="month"]').blur()
    },
    marks: {
      tab: '[data-guide="tax-tabs"]',
      tarif: 'th:text-is("Tarif")',
      potong: 'th:text-is("PPh")',
      rekap: 'button:has-text("Ekspor rekap (Excel)")',
      coretax: 'button:has-text("Isi template Coretax (BPPU)")',
    },
  },
  {
    name: 'pajak-jenis-tarif', route: '/tax',
    setup: async page => { await page.getByRole('button', { name: 'Jenis & Tarif', exact: true }).click() },
    marks: {
      tab: '[data-guide="tax-tabs"]',
      tambah: 'button:has-text("Tambah jenis")',
      kode: 'th:has-text("Kode objek pajak")',
      tarif: 'th:has-text("Tarif")',
    },
  },
  {
    name: 'pajak-spt', route: '/tax',
    setup: async page => {
      await page.getByRole('button', { name: 'SPT Masa Unifikasi', exact: true }).click()
      await page.locator('input[type="month"]').fill('2026-09')
      await page.locator('input[type="month"]').blur()
    },
    marks: {
      tab: '[data-guide="tax-tabs"]',
      kertas: 'button:has-text("Ekspor kertas kerja")',
      setor: 'text=Setor paling lambat',
      cocok: 'text=Sesuai Buku Besar',
    },
  },
  {
    name: 'gaji-karyawan', route: '/payroll',
    setup: async page => { await page.getByRole('button', { name: 'Karyawan', exact: true }).click() },
    marks: {
      tab: '[data-guide="payroll-tabs"]',
      ptkp: 'th:has-text("PTKP")',
      gaji: 'th:has-text("Gaji pokok")',
    },
  },
  {
    name: 'gaji-penggajian', route: '/payroll',
    setup: async page => { await page.getByRole('button', { name: 'Penggajian', exact: true }).click() },
    marks: {
      tab: '[data-guide="payroll-tabs"]',
      hitung: 'button:has-text("Hitung / buka penggajian")',
      bersih: 'th:has-text("Gaji bersih")',
    },
  },
  {
    name: 'aset-tetap', route: '/fixed-assets',
    marks: {
      jurnal: 'button:has-text("Buat Jurnal")',
      buku: 'th:has-text("Nilai Buku")',
      akum: 'th:has-text("Akum. Penyusutan")',
    },
  },
  {
    name: 'anggaran', route: '/budget',
    setup: async page => { await page.getByRole('button', { name: 'Realisasi vs Anggaran', exact: true }).click() },
    marks: {
      input: 'button:text-is("Input Anggaran")',
      realisasi: 'button:text-is("Realisasi vs Anggaran")',
      anggaran: 'th:text-is("Anggaran")',
      capaian: 'th:text-is("% Capaian")',
    },
  },
  {
    name: 'tutup-buku', route: '/periods',
    marks: {
      baru: 'button:has-text("Buat Periode Baru")',
      status: 'th:has-text("Status")',
      tutup: 'button[title="Tutup periode"]',
    },
  },
  {
    name: 'laporan', route: '/reports',
    marks: {
      tab: '[data-guide="reports-tabs"]',
      periode: '[data-guide="reports-period"]',
      pdf: 'button:has-text("Export PDF")',
      excel: 'button:has-text("Export Excel")',
    },
  },
  {
    name: 'riwayat-laporan', route: '/report-history',
    marks: { jenis: 'th:has-text("Jenis Laporan")', kirim: 'th:has-text("Dikirim ke")' },
  },
  {
    name: 'email', route: '/email',
    // The web edition only shows this notice; the SMTP form exists in the desktop app, which this runner does not drive.
    marks: { catatan: 'text=Pengiriman email lewat SMTP hanya tersedia di aplikasi desktop' },
  },
  {
    name: 'pengaturan', route: '/settings',
    marks: {
      tampilan: 'h2:has-text("Tampilan")',
      perusahaan: 'h2:text-is("Perusahaan")',
      contoh: 'h2:has-text("Data Contoh")',
    },
  },
]
