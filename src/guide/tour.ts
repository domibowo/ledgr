import { driver, type DriveStep } from 'driver.js'
import 'driver.js/dist/driver.css'
import { guideEntry, type GuideId } from './content'

type Text = [id: string, en: string]
type T = (id: string, en: string) => string

/**
 * A tour step points at an element carrying `data-guide="<target>"`. Text is either a registry entry
 * (so the tour and the ⓘ popovers say the same thing) or written here for layout-only remarks.
 */
type Step = { target?: string; entry?: GuideId; title?: Text; text?: Text }

export type TourName = 'app' | 'journal' | 'reports' | 'tax' | 'payroll'

export const TOURS: Record<TourName, Step[]> = {
  app: [
    { title: ['Selamat datang di Ledgr', 'Welcome to Ledgr'], text: ['Tur singkat ini menunjukkan di mana letak fungsi utama. Tekan Esc kapan saja untuk menutup; tur bisa diulang dari tombol Panduan.', 'This short tour shows where the main functions are. Press Esc any time to close it; you can repeat it from the Guide button.'] },
    { target: 'sidebar', title: ['Menu utama', 'Main menu'], text: ['Semua fitur ada di sini: pencatatan, pajak, laporan, dan pengaturan. Tombol panah di atasnya memperkecil menu.', 'Every feature is here: records, tax, reports and settings. The arrow above collapses the menu.'] },
    { target: 'nav-journal', title: ['Jurnal', 'Journal'], text: guideEntry('page.journal').short as unknown as Text },
    { target: 'nav-tax', title: ['Pajak & Penggajian', 'Tax & Payroll'], text: ['PPh yang dipotong, bukti potong, SPT Masa, dan ekspor ke Coretax. Modul bertanda BETA perlu diperiksa hasilnya sebelum dilaporkan.', 'Withheld PPh, slips, monthly returns and the Coretax export. Modules marked BETA need their results checked before filing.'] },
    { target: 'nav-reports', title: ['Laporan', 'Reports'], text: guideEntry('page.reports').short as unknown as Text },
    { target: 'company', title: ['Perusahaan aktif', 'Active company'], text: ['Semua data yang tampil milik perusahaan ini. Ganti di sini atau tambah perusahaan baru.', 'Everything shown belongs to this company. Switch here or add a new one.'] },
    { target: 'prefs', title: ['Bahasa & tema', 'Language & theme'], text: ['Ganti bahasa Indonesia/Inggris dan tema terang/gelap.', 'Switch between Indonesian/English and light/dark.'] },
    { target: 'guide', title: ['Panduan', 'Guide'], text: ['Buka kembali tur ini, tur halaman yang sedang dibuka, atau cari penjelasan di Panduan. Ikon ⓘ di sebelah fungsi menjelaskan fungsi itu.', 'Reopen this tour, the tour of the current page, or search the Guide. The ⓘ icons next to functions explain that function.'] },
    { target: 'nav-settings', title: ['Pengaturan', 'Settings'], text: ['Backup dan restore ada di sini, juga Perusahaan Contoh untuk mencoba semua fitur dengan data realistis.', 'Backup and restore live here, and so does the Sample Company for trying every feature with realistic data.'] },
  ],
  journal: [
    { target: 'journal-search', title: ['Cari entri', 'Find entries'], text: ['Cari berdasarkan nomor, keterangan, atau referensi.', 'Search by number, description or reference.'] },
    { target: 'journal-read-document', entry: 'journal.read-document' },
    { target: 'journal-new', title: ['Entri baru', 'New entry'], text: ['Buat jurnal manual. Total debit dan kredit harus sama sebelum bisa di-posting.', 'Create a manual journal. Debit and credit totals must match before it can be posted.'] },
  ],
  reports: [
    { target: 'reports-tabs', entry: 'reports.tabs' },
    { target: 'reports-period', title: ['Periode', 'Period'], text: ['Atur bulan dan tahun laporan. Laporan hanya menghitung entri yang sudah di-posting.', 'Set the month and year of the report. Only posted entries are counted.'] },
  ],
  tax: [
    { target: 'tax-tabs', title: ['Alur kerja pajak', 'Tax workflow'], text: ['Dari kiri ke kanan: PPh yang Anda potong, PPh yang dipotong pelanggan, rekap SPT Masa, lalu katalog jenis dan tarif.', 'Left to right: PPh you withheld, PPh customers withheld, the monthly return summary, then the catalogue of types and rates.'] },
  ],
  payroll: [
    { target: 'payroll-tabs', title: ['Alur penggajian', 'Payroll workflow'], text: ['Mulai dari Karyawan (data dan status PTKP), buat Penggajian per bulan, lalu gunakan SPT Masa sebagai kertas kerja pelaporan.', 'Start with Employees (data and PTKP status), create a payroll run each month, then use the Monthly return as the filing workpaper.'] },
  ],
}

/** The page tour that belongs to a route, if there is one. */
export function tourForPath(pathname: string): TourName | null {
  if (pathname.startsWith('/journal')) return 'journal'
  if (pathname.startsWith('/reports')) return 'reports'
  if (pathname.startsWith('/tax')) return 'tax'
  if (pathname.startsWith('/payroll')) return 'payroll'
  return null
}

const sel = (target: string) => `[data-guide="${target}"]`

/** Starts a tour. Steps whose element is not on screen (e.g. a button hidden in the web build) are skipped. */
export function startTour(name: TourName, t: T, onDone?: () => void) {
  const steps: DriveStep[] = []
  for (const s of TOURS[name]) {
    if (s.target && !document.querySelector(sel(s.target))) continue
    const e = s.entry ? guideEntry(s.entry) : null
    const title = s.title ?? e?.title
    const text = s.text ?? e?.short
    if (!title || !text) continue
    steps.push({
      element: s.target ? sel(s.target) : undefined,
      popover: { title: t(title[0], title[1]), description: t(text[0], text[1]) },
    })
  }
  if (steps.length === 0) return
  const d = driver({
    steps,
    showProgress: true,
    allowClose: true,
    overlayOpacity: 0.55,
    stagePadding: 6,
    stageRadius: 8,
    nextBtnText: t('Lanjut', 'Next'),
    prevBtnText: t('Kembali', 'Back'),
    doneBtnText: t('Selesai', 'Done'),
    progressText: t('{{current}} dari {{total}}', '{{current}} of {{total}}'),
    onDestroyed: () => onDone?.(),
  })
  d.drive()
}

const SEEN_KEY = 'ledgr-tour-seen'
export const tourSeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1' } catch { return true } }
export const markTourSeen = () => { try { localStorage.setItem(SEEN_KEY, '1') } catch { /* private mode: just ask again next time */ } }
