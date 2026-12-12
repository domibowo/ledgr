// One place for every piece of help text in the app. The ⓘ popovers, the guided tour and the
// searchable /guide page all read from here, so an explanation is written once and cannot drift.

export type GuideSection = 'start' | 'records' | 'tax' | 'reports' | 'system'

export type GuideEntry = {
  /** Short heading shown in the popover and in the guide list. */
  title: [id: string, en: string]
  /** One or two sentences: what it is for. Shown in the ⓘ popover. */
  short: [id: string, en: string]
  /** Optional detail (paragraphs separated by a blank line). Shown on the /guide page. */
  long?: [id: string, en: string]
  /** Where the function lives; lets the guide page link to it. */
  route?: string
  /** The handbook chapter that walks through this function (a path such as '/harian/jurnal'). */
  handbook?: string
  section: GuideSection
}

export const SECTIONS: Record<GuideSection, [string, string]> = {
  start: ['Mulai', 'Getting started'],
  records: ['Pencatatan', 'Records'],
  tax: ['Pajak & penggajian', 'Tax & payroll'],
  reports: ['Laporan & penutupan', 'Reports & closing'],
  system: ['Sistem', 'System'],
}

export const GUIDE = {
  // ── Pages ──────────────────────────────────────────────────────────────────
  'page.dashboard': {
    section: 'start', route: '/',
    title: ['Dashboard', 'Dashboard'],
    short: ['Ringkasan kondisi keuangan perusahaan aktif: kas, piutang, utang, dan laba bulan berjalan.', 'A snapshot of the active company: cash, receivables, payables and profit for the current month.'],
  },
  'page.journal': {
    section: 'records', route: '/journal', handbook: '/harian/jurnal',
    title: ['Jurnal', 'Journal'],
    short: ['Tempat mencatat semua transaksi. Setiap entri harus seimbang: total debit sama dengan total kredit.', 'Where every transaction is recorded. Each entry must balance: total debit equals total credit.'],
    long: [
      'Entri baru berstatus draft. Draft pun sudah dihitung di buku besar dan laporan. Posting mengunci entri; posting bisa dibatalkan selama periodenya belum ditutup. Selama masih draft, entri bisa diubah atau dihapus dari kolom Aksi.\n\nGunakan pencarian dan filter di atas daftar untuk menemukan entri, dan tombol ekspor untuk menyimpan daftar ke Excel.',
      'A new entry is a draft. Drafts are already counted in the ledger and reports. Posting locks the entry; it can be un-posted while its period is still open. While it is a draft, an entry can be edited or deleted from the Actions column.\n\nUse the search and filters above the list to find entries, and the export button to save the list to Excel.',
    ],
  },
  'page.recurring': {
    section: 'records', route: '/recurring', handbook: '/harian/jurnal-berulang',
    title: ['Jurnal Berulang', 'Recurring Journals'],
    short: ['Template untuk biaya rutin seperti sewa, gaji, dan langganan. Jurnal dibuat saat Anda menekan tombolnya, tidak pernah diam-diam.', 'Templates for routine costs such as rent, salaries and subscriptions. A journal is only created when you press the button, never silently.'],
  },
  'page.ledger': {
    section: 'records', route: '/ledger', handbook: '/menyiapkan/bagan-akun',
    title: ['Buku Besar', 'Ledger'],
    short: ['Rincian mutasi dan saldo berjalan per akun, dari semua entri jurnal, termasuk yang masih draf.', 'Movements and running balance per account, from all journal entries, including drafts.'],
  },
  'page.parties': {
    section: 'records', route: '/parties', handbook: '/harian/piutang-utang',
    title: ['Pelanggan & Pemasok', 'Customers & Vendors'],
    short: ['Daftar pihak lawan transaksi beserta NPWP/NIK, saldo piutang atau utang, dan umur tagihannya.', 'Counterparties with their NPWP/NIK, receivable or payable balance and the age of what they owe.'],
    long: [
      'NPWP/NIK yang diisi di sini dipakai saat membuat bukti potong dan saat mengekspor ke Coretax, jadi pastikan lengkap dan benar.\n\nBuka salah satu pihak untuk melihat tagihan yang belum lunas dan riwayat transaksinya.',
      'The NPWP/NIK entered here is used for withholding slips and the Coretax export, so keep it complete and correct.\n\nOpen a party to see its unpaid invoices and transaction history.',
    ],
  },
  'page.tax': {
    section: 'tax', route: '/tax', handbook: '/pajak/pph-dipotong',
    title: ['Pajak (PPh)', 'Income Tax (PPh)'],
    short: ['PPh yang dipotong perusahaan, PPh yang dipotong pelanggan, rekap SPT Masa Unifikasi, dan ekspor ke Coretax.', 'Tax the company withheld, tax customers withheld from it, the monthly return summary and the Coretax export.'],
    long: [
      'Modul ini masih beta: ia membantu menghitung dan menyiapkan data, tetapi hasilnya tetap perlu diperiksa sebelum dilaporkan.\n\nAlurnya: catat transaksi di Jurnal dengan opsi Potong PPh, cek hasilnya di tab PPh Dipotong, lalu siapkan SPT Masa dan ekspor file untuk Coretax.',
      'This module is still in beta: it helps calculate and prepare the data, but check the results before filing.\n\nThe flow: record the transaction in the Journal with Withhold PPh, review it in the Tax Withheld tab, then prepare the monthly return and export the file for Coretax.',
    ],
  },
  'page.payroll': {
    section: 'tax', route: '/payroll', handbook: '/pajak/penggajian-pph21',
    title: ['Penggajian (PPh 21)', 'Payroll (PPh 21)'],
    short: ['Hitung gaji dan PPh 21 bulanan karyawan dengan tarif efektif rata-rata (TER), lalu buat jurnal dan bukti potongnya.', 'Calculate monthly salary and PPh 21 with the average effective rate (TER), then create the journal and withholding slips.'],
    long: [
      'Masa Januari–November memakai tarif TER; masa terakhir (Desember atau bulan karyawan berhenti) dihitung ulang dengan tarif progresif Pasal 17 dan PTKP sesuai PMK 168/2023.\n\nModul ini masih beta; periksa hasilnya sebelum disetor dan dilaporkan.',
      'January to November use the TER rate; the final month (December or the month an employee leaves) is recalculated with the Article 17 progressive rates and PTKP per PMK 168/2023.\n\nThis module is still in beta; check the results before paying and filing.',
    ],
  },
  'page.periods': {
    section: 'reports', route: '/periods', handbook: '/akhir-periode/tutup-buku',
    title: ['Tutup Buku', 'Period Close'],
    short: ['Mengunci periode akuntansi supaya entri di dalamnya tidak berubah lagi.', 'Locks an accounting period so the entries in it can no longer change.'],
  },
  'page.fixed-assets': {
    section: 'records', route: '/fixed-assets', handbook: '/akhir-periode/aset-tetap',
    title: ['Aset Tetap', 'Fixed Assets'],
    short: ['Daftar aset beserta penyusutan garis lurus per bulan, nilai bukunya, dan pelepasan aset (dijual atau dihapuskan).', 'The asset register with monthly straight-line depreciation, book value, and disposal of assets (sold or written off).'],
    long: [
      'Untuk menjual atau menghapuskan aset, klik ikon Lepas aset di kolom Aksi. Ledgr menghitung nilai buku dan laba/rugi pelepasan lalu membuat jurnalnya. Buat penyusutan sampai bulan sebelum pelepasan lebih dulu supaya angkanya tepat. Pelepasan yang keliru bisa dibatalkan.',
      'To sell or write off an asset, click the Dispose icon in the Actions column. Ledgr works out the book value and the gain or loss on disposal and creates the journal. Generate depreciation up to the month before the disposal first so the figures are right. A disposal made by mistake can be cancelled.',
    ],
  },
  'page.inventory': {
    section: 'records', route: '/inventory', handbook: '/harian/persediaan',
    title: ['Persediaan', 'Inventory'],
    short: ['Daftar barang dagang dengan stok, harga pokok rata-rata, dan nilainya. Pembelian, penjualan, dan penyesuaian stok membuat jurnalnya sendiri.', 'Trading goods with their stock, average cost and value. Purchases, sales and stock adjustments create their own journals.'],
    long: [
      'Setiap barang punya akun persediaan dan akun HPP. Saat Anda mencatat barang masuk, keluar, atau penyesuaian, Ledgr menghitung biayanya dengan rata-rata tertimbang dan langsung memposting jurnalnya. Penjualan hanya membukukan stok dan HPP; pendapatan tetap Anda catat sebagai jurnal seperti biasa.\n\nTab Laporan Stok menunjukkan stok dan nilai per barang pada tanggal tertentu, lalu membandingkannya dengan saldo akun persediaan di Buku Besar. Selisih berarti ada jurnal manual di akun itu.',
      'Each item has an inventory account and a cost-of-goods-sold account. When you record stock in, out or an adjustment, Ledgr works out the cost at weighted average and posts the journal straight away. A sale only books stock and cost of goods sold; you still record the revenue as a normal journal.\n\nThe Stock Report tab shows stock and value per item at a date and compares it with the inventory accounts in the ledger. A difference means a manual journal touched one of those accounts.',
    ],
  },
  'page.sales': {
    section: 'records', route: '/sales', handbook: '/harian/penjualan',
    title: ['Penjualan', 'Sales'],
    short: ['Buat faktur penjualan, terbitkan menjadi jurnal piutang, lalu catat pembayaran dari pelanggan. Stok dan HPP ikut tercatat bila memakai barang.', 'Create sales invoices, issue them as receivable journals, then record customer payments. Stock and cost of goods sold follow when items are used.'],
    long: [
      'Faktur dimulai sebagai draf yang bebas diubah. Saat diterbitkan, faktur mendapat nomor dan Ledgr memposting jurnalnya: piutang pelanggan, pendapatan, dan PPN Keluaran. Pembayaran sebagian atau penuh dicatat dari faktur itu sendiri dan otomatis melunasi piutangnya.',
      'An invoice starts as a draft you can change freely. When issued it gets a number and Ledgr posts its journal: the customer receivable, revenue and output VAT. Part or full payments are recorded from the invoice itself and settle the receivable automatically.',
    ],
  },
  'page.budget': {
    section: 'reports', route: '/budget', handbook: '/akhir-periode/anggaran',
    title: ['Anggaran', 'Budget'],
    short: ['Rencanakan anggaran pendapatan dan beban, lalu bandingkan dengan realisasi dari jurnal.', 'Plan income and expense budgets, then compare them with actuals from the journal.'],
  },
  'page.bank-reconciliation': {
    section: 'records', route: '/bank-reconciliation', handbook: '/harian/rekonsiliasi-bank',
    title: ['Rekonsiliasi Bank', 'Bank Reconciliation'],
    short: ['Cocokkan mutasi rekening koran dengan catatan kas/bank di buku untuk menemukan selisih.', 'Match the bank statement lines against the cash/bank records in the books to find differences.'],
  },
  'page.reports': {
    section: 'reports', route: '/reports', handbook: '/akhir-periode/laporan',
    title: ['Laporan', 'Reports'],
    short: ['Laba Rugi, Neraca, Arus Kas, Trial Balance, aging piutang/hutang, dan PPN untuk periode pilihan.', 'Profit & Loss, Balance Sheet, Cash Flow, Trial Balance, receivables/payables aging and VAT for a chosen period.'],
  },
  'page.report-history': {
    section: 'reports', route: '/report-history', handbook: '/akhir-periode/laporan',
    title: ['Riwayat Laporan', 'Report History'],
    short: ['Daftar laporan yang pernah diekspor, supaya mudah dicari kembali.', 'A list of the reports you have exported, so they are easy to find again.'],
  },
  'page.companies': {
    section: 'system', route: '/companies', handbook: '/menyiapkan/perusahaan',
    title: ['Perusahaan', 'Companies'],
    short: ['Kelola beberapa perusahaan. Setiap perusahaan punya akun, jurnal, dan laporan sendiri.', 'Manage several companies. Each has its own accounts, journals and reports.'],
  },
  'page.import': {
    section: 'records', route: '/import', handbook: '/memindahkan-data/import-excel',
    title: ['Import Excel', 'Import Excel'],
    short: ['Masukkan banyak jurnal atau daftar akun sekaligus dari file Excel. Belum punya file? Unduh template-nya di halaman ini.', 'Bring many journal lines or a chart of accounts in from an Excel file. No file yet? Download the template on this page.'],
    long: [
      'Angka berformat Indonesia (1.234.567,89) dan angka negatif dalam kurung dibaca dengan benar. Baris dengan akun yang tidak dikenal ditolak dengan alasan yang jelas, bukan dibuatkan akun baru diam-diam.',
      'Indonesian-format numbers (1.234.567,89) and bracketed negatives are read correctly. Rows with an unknown account are rejected with a clear reason instead of silently creating a new account.',
    ],
  },
  'page.email': {
    section: 'system', route: '/email', handbook: '/akhir-periode/kirim-laporan-email',
    title: ['Email', 'Email'],
    short: ['Kirim laporan keuangan lewat Gmail, Outlook, atau SMTP kustom, dan atur akun pengirimnya.', 'Send financial reports via Gmail, Outlook or custom SMTP, and set up the sending account.'],
  },
  'page.settings': {
    section: 'system', route: '/settings', handbook: '/referensi/pengaturan',
    title: ['Pengaturan', 'Settings'],
    short: ['Tampilan, perusahaan, data contoh, cache, backup & restore, dan informasi aplikasi.', 'Appearance, company, sample data, cache, backup & restore and app information.'],
  },

  // ── Functions ─────────────────────────────────────────────────────────────
  'journal.read-document': {
    section: 'records', route: '/journal',
    title: ['Baca Dokumen', 'Read Document'],
    short: ['Pilih faktur, invoice, atau struk berformat PDF; aplikasi membuatkan draf jurnalnya. Diproses di komputer ini.', 'Choose a PDF invoice or receipt and the app drafts the journal entry. Processed on this computer.'],
    long: [
      'Hanya tersedia di aplikasi desktop. Hasil bacaan hanya draf. Periksa pihak, tanggal, jumlah, dan akun yang disarankan, lalu ubah bila perlu sebelum menyimpan.\n\nPDF hasil scan (gambar) tidak bisa dibaca; gunakan PDF yang teksnya bisa diseleksi.',
      'Only available in the desktop app. The result is only a draft. Check the party, date, amounts and suggested accounts and adjust before saving.\n\nScanned (image-only) PDFs cannot be read; use a PDF whose text can be selected.',
    ],
  },
  'journal.withhold': {
    section: 'tax', route: '/journal',
    title: ['Potong PPh', 'Withhold PPh'],
    short: ['Centang bila perusahaan memotong PPh dari pembayaran ini (di layar Baca Dokumen, aplikasi desktop). Di formulir jurnal biasa, panel pemotongan muncul di bawah baris yang memakai akun Utang PPh atau PPh dibayar dimuka. Jurnalnya mencatat PPh dan bukti potong tersimpan di modul Pajak.', 'Tick when the company withholds PPh from this payment (on the Read Document screen, desktop app). In the regular journal form, the withholding panel appears under a line that uses a PPh payable or prepaid PPh account. The journal records the PPh and the slip is stored in the Tax module.'],
  },
  'journal.posting': {
    section: 'records', route: '/journal',
    title: ['Posting', 'Posting'],
    short: ['Posting mengunci entri supaya tidak bisa diubah atau dihapus. Buku besar dan laporan sudah menghitung draf, jadi posting adalah tanda bahwa entri sudah Anda periksa. Posting bisa dibatalkan selama periodenya masih terbuka.', 'Posting locks the entry so it cannot be edited or deleted. The ledger and reports already count drafts, so posting marks the entry as checked. Posting can be undone while the period is open.'],
  },
  'tax.withheld': {
    section: 'tax', route: '/tax', handbook: '/pajak/pph-dipotong',
    title: ['PPh Dipotong', 'Tax Withheld'],
    short: ['PPh yang perusahaan potong dari pembayaran kepada pihak lain (misalnya PPh 23 atas jasa). Wajib disetor dan dilaporkan.', 'PPh the company withholds from payments to others (for example PPh 23 on services). It must be deposited and reported.'],
    long: [
      'Setoran paling lambat tanggal 15 bulan berikutnya (sejak PMK 81/2024; untuk masa sebelum Desember 2024 tanggal 10) dan SPT Masa paling lambat tanggal 20.\n\nBukti potong tanpa NPWP/NIK yang valid atau tanpa kode objek pajak tidak ikut diekspor ke Coretax; daftar masalahnya ditampilkan.',
      'Deposit is due by the 15th of the following month (since PMK 81/2024; the 10th for periods before December 2024) and the monthly return by the 20th.\n\nSlips without a valid NPWP/NIK or tax object code are left out of the Coretax export, and the problems are listed.',
    ],
  },
  'tax.received': {
    section: 'tax', route: '/tax', handbook: '/pajak/pph-dipotong',
    title: ['Dipotong Pelanggan', 'Withheld by Customers'],
    short: ['PPh yang dipotong pelanggan dari pembayaran kepada perusahaan. Menjadi kredit pajak (PPh dibayar di muka) pada SPT Tahunan.', 'PPh your customers withheld when paying you. It becomes a tax credit (prepaid PPh) in the annual return.'],
  },
  'tax.spt': {
    section: 'tax', route: '/tax', handbook: '/pajak/spt-dan-coretax',
    title: ['SPT Masa Unifikasi', 'Monthly Unification Return'],
    short: ['Rekap PPh yang dipotong per masa pajak sebagai lembar kerja untuk mengisi SPT di Coretax. Bukan pengganti pelaporan di Coretax.', 'A per-period summary of withheld PPh to work from when filing in Coretax. It does not replace filing in Coretax.'],
  },
  'tax.catalog': {
    section: 'tax', route: '/tax', handbook: '/pajak/pph-dipotong',
    title: ['Jenis & Tarif', 'Types & Rates'],
    short: ['Daftar jenis pemotongan beserta tarif, akun, dan kode objek pajak. Bisa diubah bila tarif atau kodenya berubah.', 'The withholding types with their rate, account and tax object code. Editable when a rate or code changes.'],
    long: [
      'Kode objek pajak (misalnya 24-104-03) harus ada di daftar resmi pada template DJP dan tarifnya harus sama; kalau tidak, Coretax menolak barisnya.',
      'The tax object code (for example 24-104-03) must be on the official list in the DJP template and its rate must match; otherwise Coretax rejects the row.',
    ],
  },
  'tax.coretax': {
    section: 'tax', route: '/tax', handbook: '/pajak/spt-dan-coretax',
    title: ['Ekspor ke Coretax', 'Export to Coretax'],
    short: ['Mengisi template Excel resmi DJP (BPPU, BPMP, atau BPA1) dengan data Anda, lalu file itu diubah menjadi XML dan diimpor di Coretax.', 'Fills the official DJP Excel template (BPPU, BPMP or BPA1) with your data; the file is then converted to XML and imported in Coretax.'],
    long: [
      'Unduh template terbaru dari pajak.go.id, pilih di sini, dan aplikasi hanya mengisi barisnya. Struktur, daftar acuan, dan pemetaan XML bawaan template tidak diubah. Template dengan susunan lain ditolak, tidak ditebak.\n\nFitur ini belum diuji langsung pada Coretax; coba dengan satu atau dua baris dulu.',
      'Download the latest template from pajak.go.id, pick it here and the app only fills in the rows. The template’s structure, reference lists and XML map are left untouched. A template with a different layout is refused, not guessed.\n\nThis has not yet been tried against live Coretax; start with a row or two.',
    ],
  },
  'payroll.employees': {
    section: 'tax', route: '/payroll', handbook: '/pajak/penggajian-pph21',
    title: ['Karyawan', 'Employees'],
    short: ['Data karyawan: NPWP/NIK, status PTKP (TK/0, K/1, dst.), gaji, dan tanggal mulai atau berhenti. Status PTKP menentukan kategori TER.', 'Employee data: NPWP/NIK, PTKP status (TK/0, K/1 …), salary and start or end date. The PTKP status decides the TER category.'],
  },
  'payroll.runs': {
    section: 'tax', route: '/payroll', handbook: '/pajak/penggajian-pph21',
    title: ['Penggajian bulanan', 'Monthly payroll run'],
    short: ['Satu proses per bulan: gaji bruto, PPh 21, dan gaji bersih tiap karyawan. Dari sini juga mengisi template Coretax (BPMP dan A1).', 'One run per month: gross pay, PPh 21 and net pay for each employee. This is also where you fill the Coretax templates (BPMP and A1).'],
  },
  'payroll.spt': {
    section: 'tax', route: '/payroll', handbook: '/pajak/penggajian-pph21',
    title: ['SPT Masa PPh 21', 'Monthly PPh 21 return'],
    short: ['Kertas kerja untuk menyiapkan SPT Masa PPh 21. SPT-nya sendiri dibuat di Coretax dari bukti potong yang sudah terbit.', 'A workpaper for preparing the monthly PPh 21 return. The return itself is built in Coretax from the slips already issued.'],
  },
  'reports.tabs': {
    section: 'reports', route: '/reports', handbook: '/akhir-periode/laporan',
    title: ['Jenis laporan', 'Report types'],
    short: ['Pilih laporan di tab ini, lalu atur periodenya. Semua entri pada periode itu dihitung, termasuk yang masih draf.', 'Pick a report here, then set the period. All entries in that period are counted, including drafts.'],
  },
  'reports.export-pdf': {
    section: 'reports', route: '/reports', handbook: '/akhir-periode/laporan',
    title: ['Ekspor PDF', 'Export PDF'],
    short: ['Simpan laporan yang sedang tampil sebagai PDF atau Excel. Ekspor tercatat di Riwayat Laporan.', 'Save the report you are viewing as PDF or Excel. Exports are logged in Report History.'],
  },
  'periods.close': {
    section: 'reports', route: '/periods', handbook: '/akhir-periode/tutup-buku',
    title: ['Tutup periode', 'Close a period'],
    short: ['Setelah ditutup, entri pada periode itu tidak bisa diubah, dihapus, di-post, atau di-unpost sampai periodenya dibuka kembali. Tutup setelah semua transaksi dan penyesuaian selesai.', 'Once closed, entries in that period can no longer be edited, deleted, posted or un-posted until the period is reopened. Close it after all transactions and adjustments are done.'],
  },
  'settings.demo': {
    section: 'system', route: '/settings', handbook: '/referensi/pengaturan',
    title: ['Perusahaan Contoh', 'Sample Company'],
    short: ['Membuat perusahaan lengkap dengan jurnal, PPh 23, aset, anggaran, dan rekening koran untuk mencoba semua fitur. Data aslinya tidak tersentuh.', 'Creates a full company with journals, PPh 23, assets, budget and bank lines to try every feature. Your real data is untouched.'],
  },
  'settings.backup': {
    section: 'system', route: '/settings', handbook: '/mulai/data-dan-backup',
    title: ['Backup & Restore', 'Backup & Restore'],
    short: ['Simpan seluruh data ke satu file .db, atau pulihkan dari file itu. Data hanya ada di komputer ini, jadi buat backup berkala.', 'Save all data to a single .db file, or restore from it. Data lives only on this computer, so back up regularly.'],
    long: [
      'Backup tidak dienkripsi; simpan di tempat yang aman. Aplikasi juga menyalin database otomatis sebelum pembaruan yang mengubah strukturnya.\n\nData di komputer lain berbeda: tiap perangkat punya database sendiri.',
      'Backups are not encrypted; keep them somewhere safe. The app also copies the database automatically before an update that changes its structure.\n\nData on another computer is separate: each device has its own database.',
    ],
  },
  'web.edition': {
    section: 'start',
    title: ['Edisi web (uji coba)', 'Web edition (trial)'],
    short: ['Ledgr yang berjalan di browser. Data tersimpan hanya di browser dan perangkat ini, jadi buat backup berkala dari Pengaturan.', 'Ledgr running in the browser. Data is stored only in this browser on this device, so back up regularly from Settings.'],
    long: [
      'Datanya tidak dikirim ke server mana pun: database SQLite berjalan di browser Anda. Karena itu data di perangkat atau browser lain berbeda, dan menghapus data situs di browser juga menghapus data Ledgr. Alamat yang berbeda (misalnya URL pratinjau yang berubah) juga berarti data yang berbeda.\n\nBelum tersedia di edisi web: baca dokumen PDF, lampiran bukti, pengiriman email, dan pembaruan otomatis. Ekspor PDF dibuka lewat jendela cetak browser; pilih "Simpan sebagai PDF". Hanya satu tab yang bisa membuka data pada satu waktu.',
      'No data is sent to any server: the SQLite database runs inside your browser. So data on another device or browser is separate, and clearing the site data in the browser also clears Ledgr’s data. A different address (for example a changing preview URL) also means different data.\n\nNot available in the web edition: reading PDF documents, evidence attachments, email sending and automatic updates. PDF export opens the browser’s print window; choose "Save as PDF". Only one tab can open the data at a time.',
    ],
  },
  'guide.tour': {
    section: 'start',
    title: ['Tur singkat', 'Quick tour'],
    short: ['Menunjukkan tata letak utama: menu, perusahaan aktif, bahasa dan tema, serta tombol Panduan.', 'Shows the main layout: menu, active company, language and theme, and the Guide button.'],
  },
} as const satisfies Record<string, GuideEntry>

export type GuideId = keyof typeof GUIDE

/** Reads an entry as a plain GuideEntry (the `as const` literal type is too narrow to iterate over). */
export const guideEntry = (id: GuideId): GuideEntry => GUIDE[id] as unknown as GuideEntry
export const ALL_GUIDE_IDS = Object.keys(GUIDE) as GuideId[]

/** The paragraphs of an entry's long text, or [] when it has none. */
export function paragraphs(text: string | undefined): string[] {
  return (text ?? '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
}
