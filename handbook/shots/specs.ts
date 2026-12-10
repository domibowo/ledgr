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
]
