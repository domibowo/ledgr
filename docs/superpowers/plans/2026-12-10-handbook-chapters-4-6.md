# Handbook Ledgr: Bab 4–6 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Melengkapi handbook dengan bab Pajak dan gaji (beta), Akhir bulan dan tahun, dan Referensi, lengkap dengan screenshot bertanda dan tautan dari aplikasi.

**Architecture:** Tidak ada infrastruktur baru. Semua bab ditulis sebagai `.mdx` di `handbook/docs/` memakai `<Shot>` dan skrip screenshot yang sudah ada (`handbook/shots/specs.ts` ditambah spec baru). Field `handbook` pada entri `src/guide/content.ts` dan tes drift yang sudah ada menyambungkan aplikasi ke bab.

**Tech Stack:** Docusaurus 3 (MDX), Playwright, vitest. Sudah terpasang oleh rencana pertama.

**Spec:** `docs/superpowers/specs/2026-12-10-handbook-design.md` (bagian 4, bab 4–6). Rencana pertama: `docs/superpowers/plans/2026-12-10-handbook.md` (infrastruktur dan bab 0–3, sudah selesai dan sudah di `main`).

## Global Constraints

Semua batasan rencana pertama tetap berlaku. Yang paling sering menggigit:

- Nama berkas dokumen `^[a-z0-9-]+\.mdx?$`, tanpa awalan angka; urutan lewat `sidebar_position`; path URL = path berkas tanpa ekstensi. Berkas yang diawali `_` diabaikan Docusaurus.
- Bab memakai `.mdx`; tautan antarbab memakai ekstensi berkas yang sebenarnya (`./x.mdx`); `onBrokenLinks` dan tautan Markdown rusak: `throw`.
- Build Cloudflare **tidak** menjalankan Playwright: screenshot dan `.json` penanda di-commit di `handbook/static/shots/`. Screenshot hanya tema terang, 1440×900, jam dikunci ke 2026-11-20, perusahaan contoh dibuat lewat Pengaturan → Data Contoh.
- Pembaca: orang yang biasa memakai Excel dan pindah ke Ledgr. Tiap bab diawali kotak `:::info[Di Excel → di Ledgr]`; bahasa Indonesia; ditulis **setelah** membaca kode halaman yang bersangkutan dan mencoba alurnya di `yarn dev:web` dengan Data Contoh. **Tidak boleh menggambarkan perilaku yang tidak diamati atau dibaca di kode.**
- Bila teks di `src/guide/content.ts` bertentangan dengan kode, **ikuti kode**, jangan salin teks Panduan yang keliru, dan catat pertentangannya di ledger (`Task N: note for the user: ...`). Contoh yang sudah diketahui: `reports.tabs` menyebut hanya entri yang di-posting yang dihitung, padahal laporan dan Buku Besar ikut menghitung entri Draft; ketentuan itu harus ditulis sesuai kode.
- Modul pajak dan penggajian berstatus beta: setiap bab di bawah `pajak/` memuat blok `:::caution` yang menyebut "beta" dan bahwa hasilnya perlu diperiksa sebelum dilaporkan. Bab-bab itu hanya menjelaskan cara memakai fitur, tanpa nasihat pajak; angka tarif, tenggat, dan kode objek pajak hanya boleh dikutip dari kode atau `src/guide/content.ts`, tidak dari ingatan.
- Urutan sidebar: `mulai` 1, `menyiapkan` 2, `memindahkan-data` 3, `harian` 4 (sudah ada); bab baru: `pajak` 5, `akhir-periode` 6, `referensi` 7.
- `yarn lint` root tidak boleh menambah peringatan (sekarang 7 peringatan lama, 0 error). Jangan commit `.claude/launch.json` atau berkas rahasia. Commit diakhiri `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- `HANDBOOK_ORIGIN` sudah terisi (`https://ledgr-handbook.pages.dev`); jangan diubah.

## Review Focus

1. Bab pajak dan gaji menyimpang menjadi nasihat pajak, atau memuat tarif, tenggat, atau kode yang tidak bersumber dari kode atau Panduan — tes di Task 2 memastikan blok beta ada di setiap bab `pajak/`; sisanya diperiksa pembaca dengan membandingkan tiap angka dengan sumbernya.
2. Bab Laporan menyatakan bahwa laporan hanya menghitung entri yang di-posting (kata Panduan) padahal kode menghitung Draft juga — pembaca bisa menganggap angkanya final padahal ada draf.
3. Bab Tutup Buku menjanjikan perilaku yang tidak ada (mis. membuka periode otomatis, mengubah entri yang sudah terkunci) atau tidak menyebut pesan yang benar-benar muncul saat entri di periode tertutup diubah atau di-posting.
4. Screenshot halaman yang di Data Contoh kosong atau berisi sedikit (Pajak, Penggajian, Anggaran, Aset Tetap): kotak harus tetap menunjuk elemen yang ada, dan gambar tidak boleh memuat data yang bertentangan dengan teks bab — `yarn handbook:shots` gagal dengan pesan yang menyebut spec dan key bila selector tidak ditemukan.
5. Pertanyaan umum dan kamus menautkan ke bab atau istilah yang tidak ada, atau memakai istilah yang berbeda dari label di aplikasi — tes tautan relatif di `handbook/docs.test.ts` dan build (`onBrokenLinks: 'throw'`) menangkap tautan rusak; kesesuaian istilah dengan label aplikasi diperiksa pembaca.

---

## Peta berkas

| Berkas | Tanggung jawab |
|---|---|
| `handbook/shots/specs.ts` | Spec screenshot baru untuk halaman pajak, penggajian, aset tetap, anggaran, tutup buku, laporan, riwayat laporan, email, pengaturan |
| `handbook/static/shots/*.png|json` | Hasil `yarn handbook:shots` (di-commit) |
| `handbook/docs/pajak/` | Bab 4: `gambaran`, `pph-dipotong`, `spt-dan-coretax`, `penggajian-pph21` |
| `handbook/docs/akhir-periode/` | Bab 5: `aset-tetap`, `anggaran`, `tutup-buku`, `laporan`, `kirim-laporan-email` |
| `handbook/docs/referensi/` | Bab 6: `pengaturan`, `pertanyaan-umum`, `kamus-istilah` |
| `handbook/docs.test.ts` | Daftar bab wajib bertambah per tugas; aturan blok beta untuk `pajak/` |
| `src/guide/content.ts` | Field `handbook` pada entri halaman dan fungsi yang bersangkutan (Task 5) |

---

### Task 1: Spec screenshot untuk halaman baru

**Files:**
- Modify: `handbook/shots/specs.ts`
- Generated: `handbook/static/shots/<name>.png` dan `<name>.json` untuk setiap spec baru

**Interfaces:**
- Consumes: `ShotSpec` (`name`, `route`, `setup?`, `marks`) dan runner `yarn handbook:shots` dari rencana pertama; `<Shot name alt labels>` memakai key `marks` sebagai key `labels`.
- Produces: nama screenshot yang dipakai Task 2–4: `pajak-dipotong`, `pajak-jenis-tarif`, `pajak-spt`, `gaji-karyawan`, `gaji-penggajian`, `aset-tetap`, `anggaran`, `tutup-buku`, `laporan`, `riwayat-laporan`, `email`, `pengaturan`. Key `marks` tiap spec dipilih penulis (satu key per hal yang akan dijelaskan bab) dan dipakai apa adanya oleh bab.

- [ ] **Step 1: Tambahkan 12 spec** di `SPECS`, masing-masing dengan `route` (klik sidebar bila rute ada di sidebar) dan `setup` yang membuka tab atau formulir yang dimaksud:
  - `pajak-dipotong`: `/tax`, tab **PPh Dipotong**.
  - `pajak-jenis-tarif`: `/tax`, tab **Jenis & Tarif**.
  - `pajak-spt`: `/tax`, tab **SPT Masa Unifikasi** (sertakan tombol ekspor Coretax bila ada di tab itu).
  - `gaji-karyawan`: `/payroll`, tab **Karyawan**.
  - `gaji-penggajian`: `/payroll`, tab **Penggajian**.
  - `aset-tetap`, `anggaran`, `tutup-buku`, `riwayat-laporan`, `email`, `pengaturan`: halaman masing-masing.
  - `laporan`: `/reports`, tab Laba Rugi; tandai tab laporan, pemilih periode, dan tombol ekspor PDF/Excel.
  Selector: pakai `[data-guide="…"]` bila ada (`tax-tabs`, `payroll-tabs`, `reports-tabs`, `reports-period`), selain itu selector teks Playwright seperti di spec yang sudah ada; jangan menambah atribut `data-guide` baru ke aplikasi. Tiap `marks` memakai 2–5 key, dan setiap key menunjuk elemen yang akan dijelaskan teks bab.
- [ ] **Step 2: Jalankan** `yarn handbook:shots` — Expected: exit 0 dan baris `✓ <name>` untuk 22 spec (10 lama + 12 baru). Bila sebuah selector tidak ditemukan, perbaiki selector-nya; jangan menghapus key agar skrip lulus.
- [ ] **Step 3: Buktikan kegagalan terbaca:** ubah satu selector baru menjadi ngawur sementara dan jalankan `yarn handbook:shots` — Expected: exit 1, pesan menyebut nama spec dan key; kembalikan.
- [ ] **Step 4: Lihat tiap gambar baru** (Read pada PNG-nya): kotak berada di elemen yang benar, halaman tidak menampilkan error atau status kosong yang menyesatkan, dan tidak ada data pribadi. Bila halaman kosong di Data Contoh (mis. Pajak), tetap tandai kontrol yang ada, dan catat di ledger apa yang kosong supaya bab tidak menjanjikan isi yang tidak tampak.
- [ ] **Step 5: Jalankan** `yarn handbook:test` — Expected: PASS (tes `docs.test.ts` ikut memastikan `<Shot>` yang dipakai punya berkas; belum ada bab baru).
- [ ] **Step 6: Commit** `feat(handbook): screenshot specs for tax, payroll, period-end and settings pages`.

---

### Task 2: Bab 4 — Pajak dan gaji (beta)

**Files:**
- Create: `handbook/docs/pajak/_category_.json` (label "Pajak dan gaji (beta)", position 5), `handbook/docs/pajak/gambaran.mdx`, `handbook/docs/pajak/pph-dipotong.mdx`, `handbook/docs/pajak/spt-dan-coretax.mdx`, `handbook/docs/pajak/penggajian-pph21.mdx`
- Modify: `handbook/docs.test.ts`

**Interfaces:**
- Consumes: shot `pajak-dipotong`, `pajak-jenis-tarif`, `pajak-spt`, `gaji-karyawan`, `gaji-penggajian` (Task 1); bab yang ada `../harian/jurnal.mdx` dan `../harian/piutang-utang.mdx`.
- Produces: path bab untuk Task 5: `/pajak/gambaran`, `/pajak/pph-dipotong`, `/pajak/spt-dan-coretax`, `/pajak/penggajian-pph21`.

- [ ] **Step 1: Tulis tes yang gagal** di `handbook/docs.test.ts`: tambahkan keempat bab ke `REQUIRED`, dan tes baru "setiap bab di `pajak/` memuat blok `:::caution` yang menyebut kata `beta`" (baca tiap berkas di `docs/pajak`, kecuali berkas yang diawali `_`).
- [ ] **Step 2: Jalankan** `yarn handbook:test` — Expected: FAIL (bab belum ada).
- [ ] **Step 3: Tulis keempat bab** setelah membaca `src/pages/Tax/*`, `src/pages/Payroll/*`, `electron/ipc/withholding*.ts`, `electron/ipc/payroll*.ts`, dan Opsi **Potong PPh** di form jurnal (`src/pages/JournalEntry/JournalForm.tsx`), lalu mengikuti alurnya di `yarn dev:web` dengan Data Contoh:
  - `gambaran` (position 1): apa yang dihitung dan disiapkan Ledgr dan apa yang tetap dilakukan di Coretax; alur dari Jurnal (opsi Potong PPh) ke tab; blok beta.
  - `pph-dipotong` (position 2): tiga tab halaman Pajak yang berurusan dengan catatan pemotongan (**PPh Dipotong**, **Dipotong Pelanggan**, **Jenis & Tarif**) dan kolom yang tampil; kapan bukti potong dianggap tidak lengkap (NPWP/NIK, kode objek) sesuai kode.
  - `spt-dan-coretax` (position 3): tab **SPT Masa Unifikasi** sebagai lembar kerja dan ekspor ke Coretax (BPPU/BPMP/BPA1): apa yang diunduh pengguna dari pajak.go.id, apa yang diisi Ledgr, apa yang tidak diubah.
  - `penggajian-pph21` (position 4): tab **Karyawan**, **Penggajian**, **SPT Masa**; status PTKP dan TER, masa terakhir dihitung ulang, jurnal dan bukti potong yang dihasilkan.
  Tiap bab diawali `:::info[Di Excel → di Ledgr]` dan, di bawahnya, blok `:::caution[Modul beta]`. Tiap fungsi dijelaskan dengan nama tombol dan tab persis seperti di layar; `<Shot>` dengan `labels` memakai key dari spec Task 1.
- [ ] **Step 4: Jalankan** `yarn handbook:test && yarn handbook:build` — Expected: PASS dan `[SUCCESS] Generated static files`.
- [ ] **Step 5: Baca sebagai pembaca:** `yarn handbook:dev` (port 3100) dan ikuti `penggajian-pph21` dan `pph-dipotong` langkah demi langkah di `yarn dev:web`; setiap nama tab, tombol, dan kolom harus persis sama. Bandingkan setiap angka (tarif, tenggat, kode) dengan sumbernya di kode atau `content.ts`; buang yang tidak bisa ditunjuk sumbernya.
- [ ] **Step 6: Commit** `docs(handbook): tax and payroll chapters (beta)`.

---

### Task 3: Bab 5 — Akhir bulan dan tahun

**Files:**
- Create: `handbook/docs/akhir-periode/_category_.json` (label "Akhir bulan dan tahun", position 6), `handbook/docs/akhir-periode/aset-tetap.mdx`, `handbook/docs/akhir-periode/anggaran.mdx`, `handbook/docs/akhir-periode/tutup-buku.mdx`, `handbook/docs/akhir-periode/laporan.mdx`, `handbook/docs/akhir-periode/kirim-laporan-email.mdx`
- Modify: `handbook/docs.test.ts`

**Interfaces:**
- Consumes: shot `aset-tetap`, `anggaran`, `tutup-buku`, `laporan`, `riwayat-laporan`, `email` (Task 1); bab yang ada `../harian/jurnal.mdx` (Draft dan Posting), `../menyiapkan/bagan-akun.mdx` (Klasifikasi Khusus).
- Produces: path bab untuk Task 5: `/akhir-periode/aset-tetap`, `/akhir-periode/anggaran`, `/akhir-periode/tutup-buku`, `/akhir-periode/laporan`, `/akhir-periode/kirim-laporan-email`.

- [ ] **Step 1: Tulis tes yang gagal:** tambahkan kelima bab ke `REQUIRED` di `handbook/docs.test.ts`.
- [ ] **Step 2: Jalankan** `yarn handbook:test` — Expected: FAIL.
- [ ] **Step 3: Tulis kelima bab** setelah membaca `src/pages/FixedAssets`, `Budget`, `Periods`, `Reports`, `ReportHistory`, `Email` dan handler IPC-nya (`electron/ipc/fixedAssets.ts`, `budget*.ts`, `periods.ts`, `reports.ts`, `reportHistory*.ts`, `email*.ts`), lalu mengikuti alurnya di `yarn dev:web`:
  - `aset-tetap` (position 1): daftar aset, penyusutan garis lurus per bulan, nilai buku, jurnal penyusutan yang dibuat (akun mana, kapan, bagaimana mencegah ganda), dari "daftar aset di Excel".
  - `anggaran` (position 2): menyusun anggaran pendapatan dan beban per akun per bulan dan membandingkannya dengan realisasi; dari mana realisasi dihitung (termasuk apakah Draft ikut) sesuai kode.
  - `tutup-buku` (position 3): membuat, menutup, membuka kembali, dan menghapus periode; apa yang dikunci dan **pesan yang benar-benar muncul** saat entri di periode tertutup diubah atau di-posting (coba di aplikasi); urutan yang aman (selesaikan penyesuaian lalu tutup).
  - `laporan` (position 4): tujuh tab laporan (Laba Rugi, Neraca, Arus Kas, Trial Balance, Aging Piutang, Aging Hutang, PPN), pemilih periode, ekspor PDF dan Excel, dan **Riwayat Laporan**. Syarat Klasifikasi Khusus yang dibutuhkan tiap laporan sesuai kode (mis. Arus Kas butuh akun Kas & Bank). Tulis apa yang benar-benar dihitung terkait entri Draft, mengikuti kode dan bukan teks `reports.tabs` di Panduan.
  - `kirim-laporan-email` (position 5): halaman Email, konfigurasi SMTP, mengirim laporan; sebutkan juga bila fitur ini tidak tersedia atau berbeda di edisi web (periksa di kode dan di aplikasi sebelum menulis).
  Tiap bab diawali `:::info[Di Excel → di Ledgr]` dan memakai `<Shot>` dengan key dari spec Task 1.
- [ ] **Step 4: Jalankan** `yarn handbook:test && yarn handbook:build` — Expected: PASS dan `[SUCCESS]`.
- [ ] **Step 5: Baca sebagai pembaca:** ikuti `tutup-buku` dan `laporan` langkah demi langkah di `yarn dev:web`; setiap nama tombol, tab, dan pesan harus persis sama; perbaiki yang tidak.
- [ ] **Step 6: Commit** `docs(handbook): period-end chapters — fixed assets, budget, closing, reports, email`.

---

### Task 4: Bab 6 — Referensi

**Files:**
- Create: `handbook/docs/referensi/_category_.json` (label "Referensi", position 7), `handbook/docs/referensi/pengaturan.mdx`, `handbook/docs/referensi/pertanyaan-umum.mdx`, `handbook/docs/referensi/kamus-istilah.mdx`
- Modify: `handbook/docs.test.ts`

**Interfaces:**
- Consumes: shot `pengaturan` (Task 1); semua bab yang sudah ada sebagai target tautan (pakai `./`/`../` dengan ekstensi `.mdx`).
- Produces: path bab untuk Task 5: `/referensi/pengaturan`, `/referensi/pertanyaan-umum`, `/referensi/kamus-istilah`.

- [ ] **Step 1: Tulis tes yang gagal:** tambahkan ketiga bab ke `REQUIRED` di `handbook/docs.test.ts`.
- [ ] **Step 2: Jalankan** `yarn handbook:test` — Expected: FAIL.
- [ ] **Step 3: Tulis ketiga bab:**
  - `pengaturan` (position 1): bagian-bagian halaman Pengaturan (Tampilan, Perusahaan, Data Contoh, Data & Cache, Backup & Restore, Tentang) berdasarkan `src/pages/Settings/index.tsx`. Backup dan pemulihan sudah dibahas di `../mulai/data-dan-backup.mdx`: tautkan, jangan salin.
  - `pertanyaan-umum` (position 2): 10–15 pertanyaan yang benar-benar muncul bagi pengguna Excel, diambil dari perilaku yang sudah didokumentasikan di bab lain (mis. "kenapa entri harus seimbang", "bagaimana mengoreksi entri yang sudah di-posting", "kenapa angka laporan berbeda dari Excel saya", "di mana data saya tersimpan di edisi web", "apa bedanya web dan desktop"). Setiap jawaban singkat dan **menautkan ke bab yang menjelaskan**; tidak memperkenalkan fakta baru yang belum ada di bab lain.
  - `kamus-istilah` (position 3): tabel istilah akuntansi yang dipakai di aplikasi (mis. Debit, Kredit, Posting, Draft, Tutup Buku, Saldo Normal, Klasifikasi Khusus, Piutang Usaha, Utang Usaha, Aging, TER, PTKP) dengan arti singkat dalam bahasa orang Excel dan tautan ke bab. Istilah ditulis persis seperti label di aplikasi.
- [ ] **Step 4: Jalankan** `yarn handbook:test && yarn handbook:build` — Expected: PASS dan `[SUCCESS]` (tautan rusak membuat build gagal).
- [ ] **Step 5: Periksa kesesuaian istilah:** buka aplikasi di `yarn dev:web` dan cocokkan tiap istilah di kamus dan tiap pertanyaan di FAQ dengan label di layar; perbaiki yang berbeda.
- [ ] **Step 6: Commit** `docs(handbook): reference chapters — settings, FAQ, glossary`.

---

### Task 5: Sambungkan aplikasi ke bab baru dan verifikasi akhir

**Files:**
- Modify: `src/guide/content.ts` (field `handbook` pada entri), `README.md` hanya bila ada perintah atau struktur yang berubah

**Interfaces:**
- Consumes: path bab dari Task 2–4; tes drift `src/guide/content.test.ts` yang sudah ada (path valid dan berkas ada di `handbook/docs`).

- [ ] **Step 1: Isi field `handbook`** pada entri yang belum punya, tanpa mengubah yang sudah ada: `page.tax`, `tax.withheld`, `tax.received`, `tax.catalog` → `/pajak/pph-dipotong`; `tax.spt`, `tax.coretax` → `/pajak/spt-dan-coretax`; `page.payroll`, `payroll.employees`, `payroll.runs`, `payroll.spt` → `/pajak/penggajian-pph21`; `page.fixed-assets` → `/akhir-periode/aset-tetap`; `page.budget` → `/akhir-periode/anggaran`; `page.periods`, `periods.close` → `/akhir-periode/tutup-buku`; `page.reports`, `reports.tabs`, `reports.export-pdf`, `page.report-history` → `/akhir-periode/laporan`; `page.email` → `/akhir-periode/kirim-laporan-email`; `page.settings`, `settings.demo` → `/referensi/pengaturan`.
- [ ] **Step 2: Jalankan** `yarn vitest run src/guide` — Expected: PASS. Ubah satu path menjadi ngawur sementara — Expected: FAIL dengan pesan "no handbook chapter for …"; kembalikan.
- [ ] **Step 3: Verifikasi tautan di browser:** jalankan `yarn dev:web`, buka Panduan dan popover ⓘ halaman Pajak, Penggajian, Aset Tetap, Anggaran, Tutup Buku, Laporan, dan Pengaturan — Expected: tombol **Panduan di handbook ↗** ada dan membuka `https://ledgr-handbook.pages.dev/<path>` yang sesuai (pantau `window.open`, belum perlu situs hidup untuk bab baru).
- [ ] **Step 4: Verifikasi menyeluruh:** `yarn test && yarn test:web && yarn lint && yarn tsc --noEmit -p tsconfig.json && yarn handbook:test && yarn handbook:build` — Expected: semuanya lulus; lint tetap 7 peringatan lama.
- [ ] **Step 5: Commit** `feat: link guide entries for tax, payroll, period-end and settings to their handbook chapters`.
- [ ] **Step 6: Serahkan ke pemilik:** setelah merge ke `main` Cloudflare membangun ulang kedua proyek (aplikasi dan handbook); sampaikan bahwa tautan bab baru baru bisa dibuka setelah handbook selesai dibangun, dan daftar pertentangan Panduan-vs-kode yang dicatat di ledger.
