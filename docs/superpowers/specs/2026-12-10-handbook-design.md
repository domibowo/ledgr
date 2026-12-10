# Handbook Ledgr — desain

Status: menunggu persetujuan. Belum ada yang dibangun.

## Maksud dan alasan

Ledgr dipakai oleh orang yang selama ini membukukan di Excel. Panduan bawaan (`/guide`, popover ⓘ, tur) menjawab
"apa fungsi menu ini". Orang yang pindah dari Excel bertanya hal lain: "pekerjaan yang biasa saya lakukan di
sheet, di Ledgr dikerjakan di mana dan bagaimana". Handbook menjawab pertanyaan itu, dengan screenshot bertanda supaya
pembaca bisa menemukan tombol dan kolomnya tanpa menebak.

Handbook berupa situs terpisah (Docusaurus) dengan URL sendiri. Aplikasi menautkannya, baik di edisi web maupun desktop.

**Pembaca:** orang yang terbiasa dengan Excel dan ingin pindah ke Ledgr. Bukan akuntan yang sudah paham perangkat
lunak akuntansi, dan bukan developer.

## Tujuan, bukan-tujuan, anti-tujuan

Tujuan
- Pembaca bisa memindahkan satu alur kerja Excel mereka ke Ledgr hanya dengan membaca satu bab.
- Setiap langkah ada gambarnya, dengan kotak bernomor pada elemen yang dimaksud.
- Gambar tidak usang diam-diam: satu perintah membuatnya ulang dari aplikasi yang sebenarnya.
- Dari aplikasi, satu klik membuka bab yang relevan, di web dan di desktop.

Bukan-tujuan
- Bukan pengganti panduan bawaan. Panduan tetap jadi referensi per fungsi dan tetap bekerja tanpa internet.
- Bukan kursus akuntansi atau nasihat pajak.
- Belum ada terjemahan Inggris (struktur disiapkan, isi menyusul).
- Tidak ada gerbang password, akun, atau analitik.

Anti-tujuan (dianggap gagal walau secara teknis jalan)
- Handbook menjelaskan fitur yang tidak ada atau berperilaku lain di aplikasi.
- Screenshot menampilkan data atau tampilan yang tidak bisa dihasilkan pembaca sendiri dengan Data Contoh.
- Mengubah handbook memaksa build ulang atau rilis aplikasi desktop, atau sebaliknya.
- Tautan di aplikasi mengarah ke halaman yang tidak ada.

## Batasan yang ditemukan di repo

- Desktop menolak membuka jendela dan menolak navigasi keluar (`electron/main.ts`). Satu-satunya jalan ke browser
  sistem adalah IPC `update:open-release-page` yang hanya menerima `github.com/<repo>`
  (`electron/updater.ts`). Tautan handbook di desktop butuh jalan serupa.
- Pola menambah IPC: handler di `electron/`, jembatan di `electron/bridge.ts`, tipe di `electron/electron-env.d.ts`,
  pembungkus di `src/lib/db.ts`. Edisi web memakai `electron/bridge.ts` yang sama; fungsi yang tidak ada di web
  harus ditangani di sisi halaman.
- Elemen yang sudah ditandai `data-guide="…"` untuk tur (12 target: `sidebar`, `nav-*`, `company`, `prefs`, `guide`,
  `journal-search`, `journal-read-document`, `journal-new`, `reports-tabs`, `reports-period`, `tax-tabs`,
  `payroll-tabs`).
- Root `package.json` memakai yarn classic dan tanpa workspaces. `.gitignore` mengabaikan **semua** `yarn.lock`
  (termasuk yang di subfolder). `.eslintrc.cjs` hanya mengabaikan `dist`; `yarn lint` memakai `--max-warnings 0`
  dan sekarang punya 7 peringatan lama.
- Proyek demo di Cloudflare Pages terhubung ke repo ini, cabang produksi `main`, build
  `yarn install --ignore-scripts && yarn build:web`, `NODE_VERSION=22`.
- Edisi web bisa membuat perusahaan contoh (Pengaturan → Data Contoh) yang berisi data Januari–November 2026; dialog
  `confirm()` muncul sebelum data dibuat. Bahasa dan tema disimpan di `localStorage` kunci `ledgr-ui`; banner
  `WebNotice` ditutup lewat `sessionStorage` kunci `ledgr-web-notice-dismissed`.
- Modul pajak berstatus beta; README dan aplikasi sudah memuat peringatannya.

## Pendekatan yang dipertimbangkan

A. **Satu repo, screenshot otomatis — dipilih.** Docusaurus di `handbook/`, proyek Cloudflare Pages kedua. Skrip
   Playwright membuat screenshot dan mencatat posisi elemen; komponen `<Shot>` menggambar kotak bernomor di atasnya.
   Kelebihan: gambar bisa dibuat ulang, kotak berupa teks yang bisa diedit dan diterjemahkan, satu PR bisa mengubah
   aplikasi dan handbook. Harga: tooling Playwright dan satu skrip yang harus dirawat.

B. Satu repo, screenshot manual. Tanpa skrip, tapi gambar cepat usang dan kotak tertanam di piksel. Ditolak karena
   bertentangan dengan anti-tujuan "gambar usang diam-diam".

C. Repo terpisah. Siklus rilis terpisah, tapi skrip screenshot harus menjangkau repo aplikasi dan keduanya mudah
   tidak sinkron. Ditolak untuk proyek satu orang.

Dipilih oleh pemilik: **A**.

## Rancangan

### 1. Struktur dan tooling (pilihan saya)

- `handbook/` adalah proyek Docusaurus 3 yang berdiri sendiri: `package.json` sendiri, tanpa workspaces. `yarn install`
  di root tidak menyentuhnya, jadi build demo tidak berubah. Konfigurasi dalam TypeScript. Node 22.
- Dokumen di `handbook/docs/`, `routeBasePath: '/'` (tanpa halaman beranda terpisah), bahasa bawaan `id`. Nama berkas
  **tanpa awalan angka**; urutan lewat `sidebar_position`. Dengan begitu path URL = path berkas tanpa ekstensi.
- `.gitignore`: tambah `handbook/node_modules`, `handbook/build`, `handbook/.docusaurus`. Kecualikan
  `handbook/yarn.lock` dari aturan `yarn.lock` supaya build handbook bisa direproduksi (pilihan saya; handbook hanya
  punya sedikit dependensi).
- `.eslintrc.cjs`: tambah `handbook` ke `ignorePatterns`. `tsconfig.json` root tidak berubah (tidak mencakup folder itu).
- Skrip root: `handbook:dev`, `handbook:build`, `handbook:shots` (semuanya meneruskan ke `handbook/`).
- Tema memakai warna merek Ledgr (`--color-brand` dkk. di `src/index.css`) dan ikon `public/icon.png`. Navbar punya
  tautan "Buka aplikasi" ke situs demo. Footer memuat catatan modul pajak masih beta.
- Pencarian: plugin pencarian lokal (tanpa Algolia). Pilihan plugin diserahkan ke pembangun.

### 2. Deploy (sebagian dikerjakan pemilik)

- Proyek Cloudflare Pages kedua, repo yang sama, cabang produksi `main`, root directory `handbook`, perintah build
  `yarn install && yarn build`, output `build`, `NODE_VERSION=22`. Pemilik yang membuatnya di dashboard; pembangun
  menuliskan langkah persisnya di README.
- Build di Cloudflare **tidak** menjalankan Playwright. Screenshot dan berkas penanda (`.json`) di-commit ke
  `handbook/static/shots/`, jadi build hanya perlu Docusaurus.
- Opsional untuk pemilik: atur build watch paths supaya perubahan di `handbook/` tidak membangun ulang demo dan
  sebaliknya.

### 3. Tautan dari aplikasi

- Satu modul bersama, `electron/handbook.ts` (diimpor main dan renderer, seperti `electron/bridge.ts`), memuat
  `HANDBOOK_ORIGIN` (string; kosong sampai pemilik punya URL-nya) dan `handbookUrl(path, language)`.
  Kalau `HANDBOOK_ORIGIN` kosong, semua tautan handbook **tidak ditampilkan**, jadi aplikasi tidak pernah menautkan
  ke alamat yang belum ada. Selama versi Inggris belum ada, `handbookUrl` selalu menghasilkan alamat versi Indonesia,
  apa pun bahasa aplikasi (pilihan saya); parameter `language` disiapkan untuk nanti.
- Desktop: IPC baru `handbook:open` menerima **path**, bukan URL. Main membangun URL sendiri dari `HANDBOOK_ORIGIN`,
  menolak path yang tidak diawali `/`, yang mengandung skema, `//`, atau `..`, lalu memanggil `shell.openExternal`.
  Dengan begitu daftar host yang diizinkan terjadi dengan sendirinya. Mengikuti pola `update:open-release-page`.
- Web: pembantu `openHandbook(path)` memakai `window.open(url, '_blank', 'noopener,noreferrer')`; desktop memakai IPC.
- Titik tampil:
  - Halaman Panduan: tombol "Buka handbook ↗" di kepala halaman.
  - `GuideEntry` mendapat field opsional `handbook?: string` (path bab). Popover ⓘ dan artikel Panduan menampilkan
    "Baca selengkapnya di handbook ↗" hanya untuk entri yang punya field itu.
- Penjaga anti-usang: tes vitest di root yang memastikan setiap `handbook` path di `src/guide/content.ts` punya berkas
  di `handbook/docs/`, dan setiap path dibangun hanya dari karakter aman.

### 4. Isi handbook (usulan saya, dalam bahasa Indonesia)

Tiap bab diawali kotak "Di Excel / Di Ledgr": kebiasaan lama di kiri, padanannya di kanan. Pembangun menulis tiap
bab setelah mencoba alurnya sendiri di aplikasi (dengan Data Contoh) dan **tidak boleh menggambarkan perilaku yang
tidak ia amati atau baca di kode**.

0. Mulai di sini: Ledgr untuk pengguna Excel. Tabel padanan (buku kas → Jurnal; kolom debit/kredit → entri
   seimbang; rumus SUM → laporan otomatis; tab per bulan → periode dan Tutup Buku; daftar nama akun → Bagan Akun).
   Web vs desktop, tempat data tersimpan, backup.
1. Menyiapkan: membuat perusahaan, bagan akun (bagan standar atau susun sendiri), saldo awal.
2. Memindahkan data lama: Import Excel (format angka Indonesia, pemetaan kolom, baris yang ditolak dan alasannya).
3. Pekerjaan harian: mencatat jurnal (contoh kas masuk dan keluar), jurnal berulang, piutang dan utang beserta
   pelunasan, rekonsiliasi bank.
4. Pajak dan gaji (beta): PPh 23/4(2) dan bukti potong, SPT Masa, ekspor Coretax, penggajian PPh 21. Hanya cara memakai
   fitur dan peringatan; bukan nasihat pajak. Memakai ulang teks peringatan yang sudah ada.
5. Akhir bulan dan tahun: aset tetap dan penyusutan, anggaran, tutup buku, laporan, ekspor Excel dan PDF.
6. Referensi: Pengaturan dan backup, pertanyaan umum, kamus istilah (istilah akuntansi untuk orang Excel).

Bab 0 sampai 3 dan satu pembahasan Jurnal lengkap dengan gambar adalah irisan pertama; bab 4 sampai 6 menyusul.

### 5. Screenshot dengan kotak penunjuk

- `handbook/shots/` berisi skrip Playwright (devDependency di `handbook/`, bukan di root) dan `specs.ts`.
- Alur skrip: bangun edisi web (`yarn build:web`) lalu sajikan lewat `vite preview` di port bebas; buka Chromium dengan
  konteks baru (OPFS kosong) dan ukuran tetap (mulai dari 1440×900); isi `localStorage` (`ledgr-ui`: bahasa `id`, tema
  terang) dan `sessionStorage` (banner web ditutup); kunci jam browser ke tanggal tetap di dalam rentang data contoh
  (supaya "Bulan Ini" dan sejenisnya berisi data); buat perusahaan contoh lewat Pengaturan → Buat (terima dialog
  `confirm`); lalu kunjungi tiap rute pada `specs.ts`.
- Satu spec: `{ name, route, setup?, marks: { key: selector }[] }`. Skrip menyimpan `shots/<name>.png` dan `<name>.json`
  berisi kotak tiap `key` sebagai persen terhadap ukuran gambar (bukan piksel, supaya tetap tepat saat gambar
  diperkecil). Selector utama adalah `[data-guide="…"]`.
- Target `data-guide` yang belum ada ditambahkan ke aplikasi seperlunya (atribut saja, tanpa perubahan perilaku);
  tur ikut diuntungkan.
- Komponen `<Shot name="…" labels={{ key: 'teks' }} />` di `handbook/src/components/`: menampilkan gambar, menggambar
  kotak bernomor di posisi dari JSON untuk key yang punya label (urutan nomor mengikuti urutan `labels`), dan
  menampilkan daftar bernomor di bawah gambar. Daftar itu sekaligus teks alternatif. Teks label ada di MDX, bukan di
  skrip, jadi bisa diterjemahkan.
- Skrip gagal (kode keluar bukan nol) kalau sebuah selector tidak ditemukan, supaya perubahan UI yang merusak
  penanda terlihat, bukan menghasilkan gambar tanpa kotak.
- Hanya tema terang. Ukuran berkas gambar dijaga (format dan kompresi diserahkan ke pembangun).

### 6. Verifikasi

- `yarn handbook:build` lulus dengan `onBrokenLinks: 'throw'` dan `onBrokenMarkdownLinks: 'throw'`.
- Root: `yarn test`, `yarn test:web`, `yarn lint` (tanpa peringatan baru), `tsc` tetap lulus.
- Tes penjaga tautan (bagian 3) lulus.
- Diperiksa di browser: tombol di Panduan dan tautan di popover ⓘ membuka bab yang benar di web; di desktop,
  `handbook:open` menolak path berbahaya (diuji sebagai unit test pada fungsi validasinya) dan membuka yang benar.
- Satu bab diperiksa pembaca: setiap langkah bisa diikuti persis seperti tertulis di aplikasi yang berjalan.

## Keputusan yang diambil pemilik

- Pembaca: pengguna Excel yang pindah ke Ledgr.
- Screenshot atau kotak penunjuk diinginkan.
- Pendekatan A (satu repo, screenshot otomatis).

## Pilihan saya (silakan dikoreksi)

- Docusaurus 3 dan bukan VitePress/Starlight (proyek sudah React; terjemahan dan MDX bawaan).
- Bahasa Indonesia dulu; Inggris menyusul.
- `HANDBOOK_ORIGIN` kosong sampai URL ada, dan tautan disembunyikan selama kosong.
- IPC menerima path, bukan URL.
- Screenshot di-commit; build Cloudflare tidak menjalankan Playwright.
- `handbook/yarn.lock` di-commit.
- Struktur bab di bagian 4, termasuk irisan pertama (bab 0 sampai 3).
- Pajak: cara memakai fitur saja, tanpa nasihat.

## Diserahkan kepada pembangun

Versi dan plugin pencarian, format dan kompresi gambar, ukuran viewport dan skala piksel, nama target `data-guide` yang
ditambahkan, tata letak komponen `<Shot>` di layar sempit, judul dan urutan halaman di dalam tiap bab, dan wording
tiap tabel "Di Excel / Di Ledgr" setelah alurnya dicoba sendiri.

## Dikerjakan pemilik

- Membuat proyek Cloudflare Pages kedua (langkah ada di README) dan memberi tahu URL-nya, lalu `HANDBOOK_ORIGIN` diisi.
- Menentukan kapan terjemahan Inggris dibutuhkan.
