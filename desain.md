# Spesifikasi Desain UI/UX NETTO POS

Dokumen ini merangkum analisis tampilan antarmuka dari 7 gambar desain pada folder `desain/` (`Login.png`, `Dashboard.png`, `Dashboard Role Kasir.png`, `Bahan Baku.png`, `Tambah Bahan.png`, `Resep BOM.png`, dan `Kasir.png`), serta aturan penyeragaman navigasi dan catatan penyesuaian terhadap [prd.md](file:///d:/Downloads/AppData%20Antigravity%20IDE/kelas-vibe-coding/prd.md).

---

## 1. Prinsip & Gaya Visual Umum

- **Konsep Visual:** *Mobile-First Fintech SaaS* yang profesional, bersih, dan mudah dipahami pelaku UMKM.
- **Kontras Area:** Menggunakan header/hero berwarna **Navy Gelap** (memberi kesan premium dan terpercaya) yang dipadukan dengan area konten **Abu Muda (`#F4F6FA`)** dan kartu **Putih (`#FFFFFF`)**.
- **Konsistensi Navigasi:** Seluruh halaman utama menggunakan pola **Top Header** dan **Bottom Navigation Bar** yang seragam dengan `Dashboard.png`.
- **Skala Responsif:** Desain awal berbentuk *mobile-first* (`≤ 767 px`) dan akan beradaptasi ke *tablet* (`768–1023 px`) serta *desktop* (`≥ 1024 px`) dengan sidebar navy permanen dan layout multi-kolom sesuai `prd.md`.

---

## 2. Palet Warna & Design Tokens

| Kategori | Nama Token | Kode Hex (Acuan) | Penggunaan pada Desain |
| --- | --- | --- | --- |
| **Brand Utama** | Primary Navy | `#142B50` | Latar hero header, kartu KPI gelap, tombol primer (*Masuk ke NETTO*, *+ Tambah Bahan*), tab aktif *Masuk*, dan ikon form |
| **Brand Sekunder** | Brand Blue | `#1D3178` | Tautan aksi (*Lupa password?*), variasi aksen navy |
| **Aksen CTA** | Accent Orange | `#F0A522` | Tombol aksi utama (*Mulai Transaksi Baru*, *Simpan Bahan*, *Simpan Resep*, *Selesaikan Transaksi*), highlight teks judul, logo `POS`, indikator tab aktif pada bottom nav |
| **Semantik Sukses** | Profit Green | `#16A36A` | Angka laba kotor, ikon & teks badge *Stok Aman* / *Tersedia*, badge persentase kenaikan (`↑ +12,5%`) |
| **Semantik Sukses (Bg)** | Soft Green | `#DCFCE7` | Latar pill badge status aman dan tren positif |
| **Semantik Peringatan** | Warning Amber | `#D97706` / `#FEF3C7` | Banner peringatan (*3 Bahan Stok Menipis*, *Tips Bisnis Hari Ini*, *Informasi* di Tambah Bahan), badge *Perlu Restok* / *Stok Menipis* |
| **Semantik Bahaya** | Danger Red | `#DC2626` | Badge angka notifikasi (`3`) pada ikon lonceng, status *Rugi* / *Kritis* |
| **Netral Latar** | Background | `#F4F6FA` | Latar belakang utama halaman di bawah hero header |
| **Netral Permukaan** | Card Surface | `#FFFFFF` | Permukaan kartu putih, form input, modal/bottom sheet, dan bottom navigation bar |
| **Netral Border** | Border Subtle | `#E6EAF1` | Garis tepi tipis kartu, input, pemisah daftar item, dan divider |
| **Teks** | Text Primary / Muted | `#0F172A` / `#64748B` | Teks judul & nominal (gelap) serta label sekunder/subtitle (abu-abu) |

---

## 3. Gaya Tipografi

- **Font Family:** `Plus Jakarta Sans` (seluruh elemen UI).
- **Angka Finansial:** Menggunakan gaya tebal (*Bold/ExtraBold*) dengan jarak angka yang rapi (*tabular numbers*) agar nominal Rupiah mudah dipindai.

| Hierarki | Ukuran | Ketebalan | Contoh Penggunaan di Mockup |
| --- | --- | --- | --- |
| **Hero / Page Heading** | `24–28 px` | Bold (`700`) | *Selamat Pagi, Adelia!*, *Bahan Baku*, *Iced Aren Latte*, *Kasir* |
| **Financial KPI** | `26–32 px` | Bold (`700–800`) | `Rp 2.450.000`, `Rp27.500`, `Rp9.200` |
| **Section Heading** | `18–20 px` | SemiBold/Bold (`600–700`) | *Selamat Datang!*, *Ringkasan Bisnis*, *Komposisi Bahan*, *Transaksi Terbaru* |
| **Card Title** | `14–16 px` | SemiBold (`600`) | *Biji Kopi Arabika*, *Kopi Susu Gula Aren*, *Keranjang* |
| **Body Text** | `14 px` | Regular/Medium (`400–500`) | Deskripsi banner, label form, nama item keranjang |
| **Secondary / Meta Text** | `12 px` | Regular/Medium (`400–500`) | `BHN-001 • Minuman`, `INV-001 • 14:20 • Offline`, label bottom nav |

---

## 4. Sistem Komponen UI

### 4.1 Kartu (Cards)

1. **Hero KPI Card (Navy Gelap):**
   - Latar `#142B50` dengan sudut membulat (`rounded-2xl`, `16 px`), posisi sedikit menumpuk (*overlap*) di perbatasan hero header dan area konten.
   - Memuat ikon kiri, label kecil, nominal KPI besar putih/oranye, badge tren hijau, dan tombol mini putih transparan (*Lihat Detail →*).
2. **Quick Action Card:** *(Dihapus dari Dashboard Owner pada implementasi terkini agar tampilan lebih ringkas; navigasi utama tetap melalui Bottom Navigation / Sidebar Desktop.)*
3. **Content & List Card (Putih):**
   - Latar `#FFFFFF`, border `1 px solid #E6EAF1`, radius `12–16 px`, shadow sangat halus.
   - Dipakai untuk daftar bahan (`Bahan Baku.png`), daftar transaksi (`Dashboard Role Kasir.png`), komposisi resep (`Resep BOM.png`), dan keranjang (`Kasir.png`).
4. **Banner Informasi & Peringatan (Amber/Cream):**
   - Latar `#FEF3C7` (atau gradasi lembut amber), border tipis kuning/oranye, ikon segitiga peringatan atau ikon info lingkaran, teks ringkas, dan tombol pill putih (*Lihat Detail →* / *Lihat Tips →*).

### 4.2 Tombol (Buttons)

| Jenis Tombol | Tampilan Visual | Penggunaan |
| --- | --- | --- |
| **Primary CTA (Accent Orange)** | Latar `#F0A522`, teks putih atau navy gelap tebal, radius `12 px`, tinggi nyaman sentuh (`48–52 px`) | *Mulai Transaksi Baru*, *+ Simpan Bahan*, *Simpan Resep*, *Selesaikan Transaksi* |
| **Primary Navy** | Latar `#142B50`, teks putih, radius `12 px`, lebar penuh (*full-width*) | *Masuk ke NETTO*, *+ Tambah Bahan*, tab aktif *Masuk*, chip filter aktif *Semua* |
| **Secondary Outline** | Latar `#FFFFFF`, border `#E6EAF1`, teks navy `#142B50`, radius `12 px` | *Riwayat* (sejajar dengan *Simpan Resep*), *Filter v*, pilihan metode bayar non-aktif (*Tunai*, *Transfer*) |
| **Pill Action Mini** | Latar putih / semi-transparan, radius penuh (`rounded-full`), teks `12 px` | *Lihat Detail →*, *Lihat Tips →*, toggle channel (*Offline* / *Marketplace*) |
| **Icon Button** | Lingkaran gelap transparan di header navy | Tombol kembali (`←`), lonceng notifikasi |

### 4.3 Badge & Indikator Status

Seluruh status menggunakan kombinasi **ikon + label teks + warna latar lembut** (tidak hanya mengandalkan warna):
- **Aman / Tersedia / Tren Naik:** Latar hijau lembut, ikon centang atau panah naik `↑`, teks hijau (`#16A36A`). Contoh: `Stok Aman`, `Tersedia`, `↑ +12,5% dari kemarin`.
- **Peringatan / Perlu Restok:** Latar amber lembut, ikon seru `!`, teks cokelat/oranye. Contoh: `Stok Menipis`, `Perlu Restok`.
- **Role / Label Produk:** Pill solid oranye (`Kasir`) atau pill abu-abu biru muda (`Bahan`, `POS SYSTEM`).

### 4.4 Form & Input

- **Input Standar (`Login.png`):** Label di atas input, kotak putih dengan border `#E6EAF1`, radius `10–12 px`, placeholder abu-abu.
- **Input dengan Ikon Label (`Tambah Bahan`):** Ikon kecil di dalam kotak navy (`#142B50`) sejajar di sebelah kiri teks label di atas input; untuk input angka dan satuan menggunakan gabungan kotak angka + dropdown (`1000` | `gram v`), dan **Harga Beli** + **Yield (%)** disusun 2 kolom di tablet/desktop.
- **Segmented Control:** Wadah abu-abu muda (`#F1F5F9`) berisi 2 tombol pil (`Masuk` aktif navy / `Daftar` non-aktif).

---

## 5. Penyeragaman Navigasi (Mengacu ke `Dashboard.png`)

Sesuai arahan penyesuaian desain, **seluruh halaman utama menggunakan pola navigasi dan tombol menu yang seragam dengan `Dashboard.png`**:

1. **Top Header Bar (Seragam di Semua Halaman Utama):**
   - Latar Navy Gelap (`#142B50`) dengan lengkungan/transisi halus ke area konten.
   - **Sisi Kiri:** Logo SVG custom (monogram geometris `N` berpadu panah pertumbuhan naik berwarna navy `#142B50` di atas badge gradien emas `#F7BC44`–`#E59412`) + wordmark elegan **`netto.`** (*lowercase*, titik aksen oranye `#F0A522`) dan sub-teks `Kelola Bisnis, Lebih Mudah`. (Pada sub-halaman form seperti *Tambah Bahan*, sisi kiri menampilkan tombol kembali `←` + wordmark `netto.`).
   - **Sisi Kanan:** Tombol lonceng notifikasi bulat dengan badge angka merah + avatar pengguna bulat dengan panah dropdown.
2. **Bottom Navigation Bar — Mobile (Seragam di Semua Halaman Menu Owner & Finance):**
   - Latar putih (`#FFFFFF`), border atas tipis `#E6EAF1`, menempel di bawah layar (*fixed bottom*).
   - **5 Tab Menu Tetap** (urutan & ikon sama persis dengan `Dashboard.png`):
     1. **Home** (ikon rumah)
     2. **Bahan** (ikon kotak/kubus)
     3. **Produk** (ikon alat makan/sendok-garpu)
     4. **Kasir** (ikon keranjang belanja)
     5. **Laporan** (ikon grafik batang)
   - **Status Aktif:** Garis indikator tipis berwarna Accent Orange (`#F0A522`) tepat di sisi atas tab yang sedang dibuka, disertai ikon dan label berwarna `#F0A522` (atau teks tebal navy gelap). Tab non-aktif berwarna abu-abu/navy pudar.
3. **Bottom Navigation Bar — Role Kasir (`Dashboard Role Kasir.png`):**
   - Menggunakan gaya visual yang **sama persis** (latar putih, border atas tipis, garis indikator oranye di atas tab aktif), namun hanya menampilkan menu sesuai hak akses Kasir: **Home**, **Kasir**, **Transaksi** (atau **Profil** sesuai `prd.md`).
4. **Adaptasi Desktop (`≥ 1024 px`):**
   - Bottom navigation berubah menjadi **Sidebar Navy Permanen** di sisi kiri dengan urutan menu yang konsisten (`Dashboard`, `Ingredients`, `Products`, `POS / Kasir`, `Transactions`, `Reports`, `Settings`, `Logout`), sementara Topbar putih menampilkan judul halaman, pemilih usaha, notifikasi, dan avatar.

---

## 6. Tata Letak Setiap Halaman

### 6.1 Login (`Login.png` — `#view-auth`)
- **Bagian Atas (Hero Navy):** Logo `NETTO` + `SMART BUSINESS MANAGEMENT`, badge `POS SYSTEM` di kanan atas, headline 2 warna (*"Kelola bisnis."* putih, *"Pahami keuntungan."* oranye), deskripsi singkat, dan area ilustrasi/foto coffee shop.
- **Bagian Bawah (Card Putih Overlapping):** Judul *"Selamat Datang!"*, tab `Masuk` / `Daftar`, input Email, input Password, baris `Ingat saya` + `Lupa password?`, tombol penuh navy `Masuk ke NETTO`, dan footer hak cipta di bagian paling bawah.
- **Catatan Petunjuk Login Karyawan:** Di bawah form **Daftar** (`#view-auth`), tampilkan catatan informasi lembut (*amber/info box*) yang menjelaskan bahwa tab **Daftar** khusus untuk Pemilik Usaha baru, sedangkan karyawan (`Kasir` dan `Keuangan`) cukup masuk langsung melalui tab **Masuk** menggunakan akun yang dibuatkan oleh Pemilik di halaman Profil.

### 6.2 Dashboard Owner / Finance (`Dashboard.png` & Implementasi Terkini)
- **Top Header & Sapaan:** Topbar seragam (`netto.` + notifikasi + avatar) + teks *"Selamat Pagi, Adelia!"* dengan foto produk kopi di kanan.
- **Kartu KPI Utama (Overlap):** Kartu navy **`TOTAL BUSINESS REVENUE`** menampilkan nominal besar `Rp12.450.000` dan indikator tren hijau `↗ 18,3% dibanding periode sebelumnya`.
- **Ringkasan Bisnis:** Kartu putih dengan filter periode (*7 Hari Terakhir v*), 3 kolom metrik ringkas sejajar (`Total Penjualan`, `Jumlah Transaksi`, `Rata-rata Transaksi`) + badge tren hijau, dan grafik area garis (*Sen–Min*).
- **Banner Pantau Bahan & 2 Kartu Bawah:** Banner amber **Periksa Stok Bahan Baku** dengan tombol **`Cek Bahan →`** (mengarah ke menu Bahan Baku), diikuti grid responsif (`1 kolom` di mobile agar tidak menumpuk, `2 kolom` di tablet/desktop) untuk kartu `Stok Bahan Utama` dan kartu gelap `Aktivitas Terbaru` berbentuk timeline + Bottom Nav.

### 6.3 Dashboard Role Kasir (`Dashboard Role Kasir.png`)
- **Header Operasional:** Latar navy, logo `NETTO.`, badge pill oranye `Kasir`, sapaan *"Selamat pagi!"* dan nama usaha.
- **Aksi Utama:** Tombol besar penuh Accent Orange `Mulai Transaksi Baru`.
- **Kartu Info Hak Akses:** Kartu putih menjelaskan fitur yang boleh diakses kasir dan menegaskan data sensitif (HPP, BOM, margin, laba, pajak) disembunyikan.
- **Daftar Transaksi Terbaru:** Daftar kartu transaksi milik kasir (nama menu, nomor invoice, jam, channel, total) + Bottom Nav khusus Kasir.

### 6.4 Bahan Baku (`Bahan Baku.png` & Implementasi Terkini)
- **Top Header Seragam** (`netto.`) + judul *Inventaris Bahan Baku* dengan foto biji kopi.
- **2 Kartu Ringkasan (Navy):** 2 kolom berdampingan (`Total Bahan Terdaftar` & `Total Nilai Persediaan`).
- **Banner Peringatan:** Banner amber dengan tombol *Lihat Detail →*.
- **Pencarian, Filter & CTA:** Search bar *Cari nama bahan...* + tombol *Filter v*, baris chip kategori horizontal (*Semua*, *Minuman*, *Dairy*, *Pemanis*, *Kemasan*, *Snack*), diikuti tombol penuh navy **`+ Tambah Bahan`** tepat di **atas** daftar kartu bahan.
- **Daftar Kartu Bahan (Tanpa Gambar Dummy):** Kartu putih bersih berisi nama bahan + badge status (`Stok Aman` / `Stok Menipis`), kategori & satuan di kiri, stok & nilai + tombol panah (`>`) yang mengarah ke form detail/edit bahan di kanan, serta 3 info meta sejajar di bawah (`Harga Beli`, `Yield`, `Update`) + Bottom Nav seragam.

### 6.5 Tambah Bahan (Sesuai PRD 7.4 & `agent.md`)
- **Header Form:** Topbar dengan tombol kembali `←`, wordmark `netto.`, lonceng notifikasi, dan judul *Tambah Bahan* (tanpa foto dummy di hero).
- **Kartu Live Preview Harga Bersih (Overlap):** Menampilkan badge `Bahan Baku` + `Aktif`, nama bahan secara langsung, rumus kalkulasi (`Rp120.000 ÷ (1.000 gram × 95%)`), dan hasil **Harga Bersih per satuan dasar** (`Rp126,32 / gram`).
- **Form Input:** Kartu putih berisi field **Nama Bahan**, **Harga Beli (Rp)** dan **Yield (%)** (2 kolom di `sm+`), serta **Jumlah Beli & Satuan** (`gram`, `kilogram`, `mililiter`, `liter`, `pcs`), lengkap dengan validasi input (`> 0` dan `1–100%`).
- **Info Banner, CTA & Navigasi:** Banner informasi **Catatan Perhitungan HPP (Historical Cost Locking)** di atas tombol **Batal** dan **+ Simpan Bahan**, serta Bottom Nav tetap tampil dengan tab **Bahan** aktif.

### 6.6 Katalog Produk (`produk.jpg`)
- **Header Katalog (Navy):** Breadcrumb `NETTO POS / KATALOG`, judul `Produk`, ikon fork-knife di kanan atas, banner foto katalog menu, `Total produk aktif` (`18 Produk`), dan kotak `Rata-rata margin` (`57,8%`).
- **2 Kartu Ringkasan:** `Produk dengan resep` (`15` / `Sudah memiliki BOM`) dan kartu amber `Perlu evaluasi margin` (`3 Produk` / `Periksa harga jual`).
- **Toolbar Katalog:** Judul `Katalog Produk` + tombol pill oranye `+ Tambah Produk`, search bar *Cari nama produk...*, chip filter (`Semua`, `Coffee`, `Non Coffee`, `Food`), dan penghitung jumlah produk.
- **Daftar Produk Accordion:** Kartu produk dengan foto, nama, komposisi singkat, harga jual, badge status margin (`Sehat` / `Perhatian`), dan persentase margin. Saat dibuka, menampilkan `Ringkasan perhitungan` (`Harga jual offline`, `HPP per porsi`, `Laba kotor per porsi`, status `Resep / BOM: Tersedia`) serta tombol `Edit Produk` dan `Lihat Resep →` (mengarah ke halaman *Produk & Resep / BOM*).

### 6.7 Produk & Resep / BOM (`Resep BOM.png`)
- **Header Produk (Navy):** Breadcrumb oranye `PRODUK / RESEP (BOM)`, nama produk (*Iced Aren Latte*), kode & versi resep, serta 3 kolom metrik ringkas (`Harga jual`, `Hasil`, `Margin` berwarna oranye).
- **Komposisi Bahan:** Kartu putih berisi daftar bahan, takaran di bawah nama bahan, dan subtotal biaya di kanan.
- **Ringkasan HPP:** Kartu putih berisi rincian `Total bahan`, `Overhead`, `HPP / porsi` (tebal & besar), dan `Laba kotor` (hijau).
- **Aksi Bawah:** 2 tombol sejajar (`Riwayat` putih outline di kiri, `Simpan Resep` Accent Orange di kanan) + Bottom Nav seragam (`Produk` aktif).

### 6.8 POS / Kasir, Meja Aktif & Antrean Dapur (`#view-kasir`)
- **Tab Ruang Kerja Kasir:** Segmented tab di atas panel kasir untuk berpindah antara **`Kasir & Menu`** (`#kasirPosPanel`) dan **`Meja Aktif & Dapur`** (`#kasirActiveTablesPanel`) lengkap dengan badge jumlah pesanan aktif (`#kasirActiveTablesBadge`).
- **Katalog Produk:** Grid 2 kolom kartu produk putih berisi area foto, nama produk, kode produk, dan harga jual tebal (tanpa HPP/margin).
- **Keranjang Belanja & Pemilih Meja:** Kartu putih berisi pemilih **`Nomor Meja / Takeaway`** (`#kasirTableSelect`: `Takeaway`, `Meja 01`–`Meja 15`), daftar item + harga, diskon, baris pajak (*PBJT 10%*), catatan pesanan (`#kasirOrderNote`), `Total Pembayaran`, serta dua tombol aksi utama: **`Simpan Open Bill`** (navy) dan **`Bayar Langsung`** (oranye).
- **Alur Pembayaran & Pelunasan:** Pilihan metode (`QRIS`, `Transfer Bank`, `Tunai`), detail pembayaran termasuk input opsional **No. Referensi / RRN** (`#kasirPaymentRef`) untuk non-tunai, serta tombol **`Konfirmasi & Selesaikan`** dengan proteksi anti-klik ganda dan tampilan struk digital.
- **Panel Meja Aktif & Dapur:** Menampilkan 3 ringkasan cepat (`Meja Aktif`, `Antrean Dapur`, `Tagihan Berjalan`), **Denah Meja** (`Takeaway`, `Meja 01`–`Meja 15`) dengan indikator warna (`Kosong` hijau, `Diproses` kuning, `Open Bill` merah) yang dapat diketuk langsung untuk pesanan baru atau pelunasan, filter chip status (`Semua Aktif`, `Diproses Dapur`, `Belum Bayar`), tombol **Segarkan**, indikator **Printer BT**, serta kartu pesanan berjalan dengan tombol **`Cetak Dapur (BT)`**, **`Cetak 58mm`**, toggle status dapur sekali klik, **`+ Tambah Menu`**, dan **`Bayar / Lunasi`**.
- **Dual-Mode Cetak Thermal 58mm (Web Bluetooth ESC/POS + Fallback `@media print`):** Mendukung cetak langsung ke printer thermal 58mm via Web Bluetooth API (`connectBluetoothPrinter`, chunking ~100 byte) dengan fallback otomatis ke `#receipt-print-area` (`58mm`, monospace `10.5px`, 32 karakter/baris, hitam di atas putih) via `window.print()`. Struk menyesuaikan rincian Tunai, QRIS (Issuer, NMID, Ref/RRN), atau Transfer Bank, sedangkan **Tiket Dapur** memakai format 32 karakter tanpa harga (`TIKET DAPUR`, `No. Order`, `Meja`, `Status`, `Waktu`, `Kasir`, `MENU/QTY`, `Total Item`, `Catatan`, `*** SEGERA PROSES ***`).

### 6.9 Profil Saya & Manajemen Tim (`#view-profil`)
- **Header Profil (Navy):** Avatar inisial, nama pengguna, email akun, dan badge role (`PEMILIK` / `KEUANGAN` / `KASIR`).
- **Kartu Profil Saya & Informasi Usaha:**
  - Untuk `Pemilik`: seluruh field **Informasi Usaha** (`Nama usaha`, `Alamat usaha`, `Nomor telepon`) dapat diedit melalui tombol **Edit**.
  - Untuk akun **Karyawan (`Kasir` & `Keuangan`)**: seluruh input pada bagian **Informasi Usaha** ditampilkan dalam kondisi **read-only** (`bg-[#F8FAFC]`, tanpa tombol Edit) disertai banner informasi bahwa data usaha dikelola oleh Pemilik.
- **Kartu Manajemen Tim & Karyawan (`#teamManagementCard` — Khusus `Pemilik`):**
  - Menggunakan kartu *glassmorphism* / permukaan bersih konsisten dengan border `#E6EAF1` dan radius `16 px`.
  - Memuat tombol **`+ Tambah Karyawan`** di kanan atas serta daftar karyawan aktif dengan badge peran (**`Kasir`** berlatar amber lembut `#FEF3C7` dan **`Keuangan`** berlatar biru lembut `#E0E7FF`) serta tombol hapus.
- **Modal Tambah Karyawan (`#modalAddEmployee`):**
  - Modal / *bottom sheet* bersih berisi input **Nama Karyawan**, **Email Login**, **Password**, pilihan **Role Akses (`Kasir` / `Keuangan`)**, serta tombol **Batal** dan **Simpan Akun Karyawan**.

---

## 7. Catatan Penyesuaian Desain Terhadap PRD MVP (`prd.md`)

Agar selaras dengan ruang lingkup **P0 MVP** di `prd.md`, berikut penyesuaian yang perlu diterapkan saat implementasi atau revisi mockup:

1. **Penyeragaman Navigasi:**
   - Pastikan `Bahan Baku.png`, `Resep BOM.png`, dan `Kasir.png` memakai **Top Header** yang sama persis dengan `Dashboard.png` (logo `NETTO POS`, lonceng notifikasi, dan avatar).
   - Pastikan seluruh halaman menu utama memakai **Bottom Navigation Bar** yang sama dengan `Dashboard.png`.
2. **Fokus Costing (Bukan Stok) pada MVP (P0):**
   - Modul manajemen stok (`Stok Menipis`, `Total Nilai Persediaan`, `Perlu Restok`) masuk fase **P2**.
   - Pada **Dashboard Owner**, kartu ringkasan dan alert diarahkan ke **Total Omzet**, **Total HPP**, **Laba Setelah HPP**, **Margin Rata-rata**, **Margin Alert**, dan **Tax Radar**.
   - Pada **Bahan Baku** & **Tambah Bahan**, form dan kartu difokuskan pada **Harga Beli**, **Jumlah Beli**, **Satuan**, **Yield (%)**, dan preview **Harga Bersih per satuan dasar**.
3. **Kelengkapan Fitur pada Resep & Kasir:**
   - **Resep BOM:** Tambahkan input **Biaya Kemasan**, pilihan **Overhead per batch / per porsi**, dan panel **Simulator Harga Online (Komisi %)**.
   - **Kasir:** Tambahkan kontrol kuantitas (`+/-`), input **Diskon**, input **Uang Diterima & Kembalian** saat metode `Tunai` dipilih, serta selaraskan label (`Marketplace` → `Online`, `Selesaikan Transaksi` → `Bayar Sekarang`).
4. **Layout Desktop:**
   - Saat dibuka di layar desktop (`≥ 1024 px`), `Resep BOM` dan `Kasir` menggunakan layout **2 kolom berdampingan** (kiri: ringkasan/katalog, kanan: builder resep/keranjang) dengan **Sidebar Navy** di sisi kiri.
