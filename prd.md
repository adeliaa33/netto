# PRD NETTO POS

**Product Requirements Document** • Versi 1.1 • 14 Desember 2026 • Target MVP live: 18 Desember 2026

---

## 1. Ringkasan Produk

**NETTO (From Net Costing to Net Profit)** adalah aplikasi web SaaS keuangan dan POS untuk UMKM F&B. Pemilik usaha mengetahui HPP dan laba sebenarnya per produk dan per channel penjualan, bukan hanya omzet. Tampilannya setara aplikasi fintech profesional dan mudah dipakai, dengan perhitungan akuntansi yang serius di belakangnya.

- **Tagline:** From Net Costing to Net Profit.
- **Slogan produk:** Know Your Cost. Protect Your Profit.

| Informasi | Spesifikasi |
| --- | --- |
| Nama produk | NETTO (alternatif: Netto POS) |
| Kategori | Business Management dan Financial POS |
| Target pengguna | Pemilik, staf keuangan, dan kasir UMKM |
| Industri awal | F&B, minuman, kuliner, produksi rumahan |
| Platform | Web responsive, mobile-first, desktop optimized |
| Frontend | Next.js App Router, TypeScript, Tailwind CSS |
| Backend | Supabase (PostgreSQL, Auth, RLS) |
| Deployment | GitHub dan Vercel |

### Visi

Membantu pelaku UMKM memahami kondisi keuangan usahanya berdasarkan biaya produksi yang sebenarnya, bukan hanya jumlah uang yang masuk.

### Misi

1. Menghilangkan kesalahan perhitungan HPP.
2. Membantu menentukan harga jual berdasarkan target keuntungan.
3. Menyatukan pencatatan penjualan dan perhitungan biaya produksi.
4. Menyajikan informasi laba setelah HPP secara otomatis.
5. Membantu pemilik memantau omzet tahunan dan kewajiban pajaknya.

### Masalah UMKM dan Solusi NETTO

| Permasalahan UMKM | Solusi NETTO |
| --- | --- |
| Tidak menghitung penyusutan bahan | Yield Cost Calculator |
| Tidak mengetahui modal per porsi | Recipe Costing |
| Harga online tidak memperhitungkan komisi | Multi-Channel Pricing |
| Hanya mengetahui omzet | Net Profit Dashboard |
| Harga bahan naik tanpa disadari | Price Shock Alert |
| Sulit memantau omzet tahunan | Tax Radar |

### Tujuan MVP (Live 18 Desember 2026)

1. Pengguna dapat login dan mengelola usaha miliknya dengan data terisolasi (RLS).
2. Bahan baku dan resep menghasilkan HPP per porsi otomatis, termasuk yield.
3. Harga offline dan harga online (setelah komisi) dapat disimulasikan.
4. Kasir dapat bertransaksi, dan HPP serta harga saat transaksi terkunci.
5. Pemilik dan Keuangan melihat omzet, HPP, laba setelah HPP, dan margin; Kasir hanya melihat dashboard dan laporan kasir.

---

## 2. Pengguna dan Hak Akses (RBAC)

Pemilik usaha dan Keuangan dapat mengakses semua menu. Kasir hanya mengakses Dashboard Kasir, POS, dan beberapa laporan yang dibutuhkan kasir. Satu usaha dapat memiliki beberapa akun dengan role berbeda.

| Role | Pengguna | Ringkasan akses |
| --- | --- | --- |
| Owner (Pemilik) | Pemilik usaha | Semua menu, semua data, pengaturan, dan pengelolaan pengguna |
| Finance (Keuangan) | Staf keuangan dan admin | Semua menu dan data usaha; tidak dapat mengubah role Pemilik |
| Cashier (Kasir) | Kasir outlet | Dashboard Kasir, POS, transaksi miliknya, dan Laporan Kasir |

### Matriks Akses Menu

| Menu | Pemilik (`owner`) | Keuangan (`finance`) | Kasir (`cashier`) |
| --- | --- | --- | --- |
| Dashboard | Dashboard keuangan penuh | Dashboard keuangan penuh | Dashboard terbatas (hanya Total Penjualan, Jumlah Transaksi, Rata-rata Transaksi; tanpa Laba Bersih, Margin, HPP, Margin Alert, dan Kuota Pajak) |
| Ingredients (Bahan Baku) | Ya | Ya | Disembunyikan |
| Products (Produk dan Resep) | Ya (penuh) | Ya (penuh) | **Read-only** (hanya daftar Produk Aktif & harga jual; tanpa HPP/margin dan tanpa tombol tambah/edit/hapus/resep) |
| POS / Kasir | Ya | Tidak | Ya |
| Transactions (Riwayat Transaksi) | Semua transaksi (dengan HPP & laba) | Semua transaksi (dengan HPP & laba) | Riwayat transaksi miliknya (tanpa detail HPP/laba) |
| Reports (Laporan) | Semua laporan | Semua laporan | Disembunyikan |
| Profil Saya & Manajemen Tim | Penuh + edit info usaha + **Manajemen Tim** | Profil Pribadi (info usaha read-only, tanpa Manajemen Tim) | Profil Pribadi (info usaha read-only, tanpa Manajemen Tim) |
| Logout | Ya | Ya | Ya |

### Dashboard Kasir

- Sapaan dan tombol besar **Mulai Transaksi**.
- Penjualan hari ini (nilai penjualan dan jumlah transaksi) dari transaksi miliknya.
- Rincian per metode pembayaran (tunai, QRIS, transfer) dan per channel (offline, online).
- Transaksi terbaru miliknya dengan akses cetak ulang struk.

### Laporan Kasir

| Laporan | Isi |
| --- | --- |
| Penjualan harian | Total penjualan dan jumlah transaksi per hari atau per jam |
| Rekap metode pembayaran | Total tunai, QRIS, dan transfer; dasar pencocokan uang tunai di laci |
| Rekap channel | Penjualan offline dan online |
| Produk terjual | Jumlah per produk pada periode tertentu |
| Riwayat transaksi | Daftar invoice miliknya dengan cetak ulang struk |

> **Batasan Kasir:** Kasir tidak boleh melihat HPP, harga bersih bahan, resep, margin, laba, komisi, pajak dan Tax Radar, biaya operasional, serta laporan keuangan.

### Penegakan Hak Akses

1. **Database:** Tabel `business_members` menyimpan `business_id`, `user_id`, dan `role` (`owner`, `finance`, `cashier`). RLS membatasi akses per usaha dan role.
2. **Server:** Middleware dan pemeriksaan di server action atau RPC; kasir yang membuka `/ingredients`, `/products`, `/reports/profit`, atau `/settings` ditolak dan diarahkan ke dashboard kasir.
3. **Data kasir:** POS dan laporan kasir memakai view atau fungsi RPC khusus yang tidak memuat kolom HPP, harga bersih, margin, maupun laba, sehingga data tersebut tidak terkirim ke browser kasir.
4. **Tampilan:** Menu dan halaman disesuaikan role, tetapi tidak menjadi satu-satunya pengaman.
5. **Audit:** Perubahan harga bahan, resep, dan hak akses mencatat pengguna, waktu, serta nilai sebelum dan sesudah.

---

## 3. User Journey

1. **Register / Login:** Pemilik membuat akun dan mengisi identitas usaha.
2. **Setup bahan baku:** Memasukkan harga beli, jumlah, satuan, dan yield.
3. **Membuat produk dan resep:** Memilih bahan, takaran, batch yield, kemasan, dan overhead.
4. **Menentukan harga jual:** Harga offline dan simulasi harga online setelah komisi.
5. **Transaksi POS:** Kasir memilih produk, channel, pembayaran, lalu menyimpan transaksi.
6. **Melihat hasil keuangan:** Sistem menghitung omzet, HPP historis, laba setelah HPP, margin, dan estimasi pajak.

---

## 4. Ruang Lingkup Fitur

Prioritas dibagi tiga agar target lima hari tidak melebar.

| Prioritas | Fitur |
| --- | --- |
| **P0, wajib MVP** | Authentication dan proteksi akun; role Owner, Finance, dan Cashier dengan pembatasan menu dan data; master bahan baku dan kalkulasi yield; produk dan resep; kalkulator HPP dan harga online; POS dan pembayaran; penguncian HPP historis; dashboard keuangan dan Dashboard Kasir; riwayat transaksi; RLS dan deployment |
| **P1, berikutnya** | Detail invoice dan cetak struk; laporan laba rugi per periode; Laporan Kasir lengkap; Margin Alert dan Price Shock; Tax Radar dengan profil pajak; ekspor laporan; antarmuka kelola pengguna; riwayat versi resep |
| **P2, lanjutan** | Manajemen stok, pembelian bahan, dan stock opname; supplier; multi-outlet; integrasi marketplace dan settlement; backup dan ekspor otomatis |

> **Catatan:** Modul stok tidak otomatis tersedia hanya karena POS mencatat penjualan. Pengurangan persediaan membutuhkan sistem stok tersendiri (P2).

---

## 5. Design System Navy Premium

| Warna | Kode | Peran |
| --- | --- | --- |
| Primary Navy | `#142B50` | Sidebar, tombol utama, judul |
| Brand Blue | `#1D3178` | Aksen dan tautan |
| Accent Orange | `#F0A522` | Tombol aksi utama (misalnya Bayar Sekarang) |
| Profit Green | `#16A36A` | Laba, status sehat, kenaikan |
| Background | `#F4F6FA` | Latar halaman |
| Card Surface | `#FFFFFF` | Kartu dan tabel |

| Elemen | Ukuran |
| --- | --- |
| Page heading | 24–28 px |
| Section heading | 18–20 px |
| Card title | 14–16 px |
| Body text | 14 px |
| Secondary text | 12 px |
| Financial KPI | 26–32 px |

- **Font:** Plus Jakarta Sans. **Ikon:** Lucide outline.
- **Komponen:** Radius 10–16 px, border `#E6EAF1`, shadow sangat tipis, transisi 150–200 ms.
- **Tombol:** Primer navy, sekunder putih dengan border, sukses hijau, peringatan oranye, bahaya merah.
- **Aksesibilitas status:** Status tidak hanya mengandalkan warna; selalu ada label dan ikon.

---

## 6. Navigasi dan Layout

Desktop memakai sidebar navy permanen dan topbar putih. Urutan menu sama di seluruh halaman.

| Area | Isi |
| --- | --- |
| Sidebar (Owner dan Finance) | Logo `NETTO.`; Dashboard, Ingredients, Products, POS / Kasir, Transactions, Reports, Settings; kartu paket usaha di bagian bawah; Logout |
| Sidebar (Cashier) | Logo `NETTO.`; Dashboard, POS / Kasir, Transactions, Laporan Kasir; Logout |
| Topbar | Tombol menu, judul halaman (Dashboard, Bahan Baku, Produk dan Resep, Kasir), pemilih usaha (contoh: Toko Kopi Kita), notifikasi, avatar akun |
| Mobile (Owner, Finance) | Bottom navigation: Home, Bahan, Produk, Kasir, Laporan; menu lain lewat akses tambahan |
| Mobile (Cashier) | Bottom navigation: Home, Kasir, Transaksi, Profil |

> **Catatan:** Kartu paket (contoh: UMKM Maju Jaya, Premium Plan) pada mockup hanya elemen visual. Pengelolaan paket langganan di luar cakupan MVP.

---

## 7. Spesifikasi Halaman

Angka pada mockup adalah data simulasi. Mockup menjadi acuan tampilan, bukan aplikasi yang sudah berfungsi.

### 7.1 Autentikasi Satu Pintu (Login dan Register)

- **Layout:** Sisi kiri branding NETTO, tagline, dan ilustrasi finansial; sisi kanan form autentikasi.
- **Alur Autentikasi Satu Pintu:**
  - **Tab Daftar (Khusus Pemilik Usaha Baru):** Mengisi Nama Pemilik, Nama Usaha, Email, Password, dan Konfirmasi Password. Pendaftaran otomatis membuat `business_id` unik dan menetapkan role `owner` (`Pemilik`).
  - **Tab Masuk (Pemilik & Karyawan):** Satu pintu login untuk Pemilik (`owner`) maupun Karyawan (`cashier` dan `finance`). Setelah autentikasi berhasil, sistem membatasi menu dan data sesuai matriks hak akses role.
  - **Pembuatan Akun Karyawan:** Akun `cashier` dan `finance` tidak mendaftar sendiri lewat tab Daftar, melainkan ditambahkan oleh Pemilik melalui bagian **Manajemen Tim / Karyawan** di halaman **Profil Saya**, lalu login langsung lewat tab **Masuk**.
- **Validasi:** Email valid, password minimal 6–8 karakter, konfirmasi harus sama, pesan error mudah dipahami.

### 7.2 Dashboard Pemilik dan Keuangan

Halaman utama setelah login untuk role Owner dan Finance.

| Kartu KPI (30 hari) | Contoh | Catatan |
| --- | --- | --- |
| Total Omzet | Rp12.450.000, +12,5% | Setelah diskon penjual |
| Total HPP | Rp7.200.000, +8,7% | Dari HPP historis transaksi |
| Laba Setelah HPP | Rp5.250.000, +18,3% | Bukan laba bersih akuntansi; lihat bagian 7.8 |
| Margin Rata-rata | 42,2%, label Sehat | Laba setelah HPP dibagi omzet |

- **Tren Penjualan:** Grafik garis omzet dan laba; pilihan 7 hari, 30 hari, bulan ini, tahun ini.
- **Margin Alert:** Produk dengan margin di bawah ambang (bawaan 25%, dapat diatur), lengkap dengan foto, nama, dan margin. Contoh: Es Teh Manis 18%, Kopi Susu Gula Aren 22%. Klik membuka produk.
- **Tax Radar:** Progres omzet tahunan terhadap ambang Rp500 juta. Contoh: Rp320.450.000 dari Rp500.000.000 (64%). Ditampilkan sebagai pemantauan, hanya jika profil pajak menyatakan WP Orang Pribadi yang memenuhi syarat fasilitas.
- **Transaksi Terbaru:** Invoice, channel, total; tombol **Lihat Semua Transaksi**.
- **Interaksi:** Klik KPI membuka laporan terkait, klik grafik membuka detail periode, klik alert membuka produk, klik transaksi membuka invoice.
- **Label:** Gunakan *Laba Setelah HPP* atau *Estimasi Laba*, bukan *Laba Bersih*, selama biaya operasional belum dicatat.

### 7.3 Dashboard Kasir

Tata letak sederhana untuk role Cashier: sapaan, tombol **Mulai Transaksi**, penjualan hari ini, rekap metode pembayaran, dan transaksi terbaru miliknya. Tidak ada HPP, margin, laba, pajak, maupun grafik keuangan (lihat bagian 2).

### 7.4 Ingredients: Bahan Baku

- **Header:** Judul Bahan Baku dan tombol **Tambah Bahan**. Banner info: harga bersih dihitung otomatis dengan memperhitungkan penyusutan (yield), dapat ditutup.
- **Toolbar:** Pencarian bahan, filter satuan (Semua Satuan).
- **Tabel:** No, Nama Bahan, Harga Beli, Jumlah Beli, Satuan, Yield, Harga Bersih, Aksi (edit, hapus). Footer: Menampilkan 1–5 dari 5 data, dengan pagination.

| Nama bahan | Harga beli | Jumlah beli | Satuan | Yield | Harga bersih |
| --- | --- | --- | --- | --- | --- |
| Kopi Bubuk | Rp120.000 | 1.000 | gram | 95% | Rp126,32 |
| Susu Cair UHT | Rp14.000 | 1.000 | ml | 90% | Rp15,56 |
| Gula Pasir | Rp16.000 | 1.000 | gram | 98% | Rp16,33 |
| Es Batu | Rp2.000 | 1.000 | pcs | 100% | Rp2,00 |
| Cup Plastik 16oz | Rp120.000 | 1.000 | pcs | 100% | Rp120,00 |

- **Form Tambah Bahan:** Nama bahan, harga beli (Rp), jumlah beli, satuan (`gram`, `kilogram`, `mililiter`, `liter`, `pcs`), yield (%). Panel menampilkan estimasi harga bersih per satuan dasar secara langsung, misalnya `Rp126,32` dari `Rp120.000 ÷ (1.000 × 95%)`.

**Aturan sistem:**

1. Yield wajib 1–100%; harga beli dan jumlah beli lebih besar dari nol.
2. Bahan yang dipakai resep tidak dihapus permanen; gunakan nonaktif atau tangani relabuatsinya.
3. Perubahan harga memperbarui estimasi HPP produk terkait, tetapi tidak mengubah HPP transaksi lama.
4. Perubahan harga bahan di atas ambang tertentu memicu Price Shock Alert (P1).
5. **Empty state:** *Belum ada bahan baku. Tambahkan bahan pertama untuk mulai menghitung HPP produk.*

### 7.5 Products: Produk dan Resep (Kalkulator HPP)

Fitur pembeda utama NETTO. Halaman daftar produk menampilkan foto, nama, kategori, harga jual, HPP, margin dengan badge, dan status aktif. Halaman detail memakai dua kolom.

- **Kolom kiri (ringkasan produk):** Foto produk (opsional), nama, badge margin, harga jual offline, kartu HPP per Porsi dan margin.
- **Kolom kanan:**
  1. **Informasi produk:** Nama, kategori (`Kopi`, `Non Kopi`, `Snack`), foto, hasil resep (batch yield), harga jual offline, komisi online.
  2. **Resep (Bill of Materials):** Tabel Bahan, Takaran, Harga Bersih, Subtotal, dengan tombol **Tambah Bahan**, edit takaran, hapus bahan.
  3. **Biaya tambahan:** Biaya kemasan dan overhead. Overhead dapat dipilih per batch atau per porsi; jika per batch, dibagi batch yield.
  4. **Simulator Harga:** Input harga offline dan komisi online; hasil harga online yang direkomendasikan beserta margin online.

**Contoh resep (batch yield 1):**

| Bahan | Takaran | Harga bersih | Subtotal |
| --- | --- | --- | --- |
| Kopi Bubuk | 18 g | Rp126,32 | Rp2.274 |
| Susu Cair UHT | 100 ml | Rp15,56 | Rp1.556 |
| Gula Pasir | 15 g | Rp16,33 | Rp245 |
| Biaya Kemasan | — | — | Rp500 |
| Biaya Overhead | — | — | Rp500 |
| **HPP per porsi** | | | **Rp5.075** |

- **Indikator margin:** Sehat `≥ 30%`, Tipis `15–29,99%`, Kritis `< 15%`. Margin negatif diberi label **Rugi**, bukan Kritis.
- **Tombol:** **Simpan Produk**, **Simpan Perubahan**, **Simulasikan Harga**. Perubahan resep memengaruhi HPP transaksi berikutnya saja.

### 7.6 POS: Kasir Digital

Halaman transaksi paling penting; dapat diakses semua role.

- **Desktop, dua panel:** Kiri Katalog Produk, kanan Keranjang Belanja.
- **Katalog:** Pencarian, filter kategori (`Semua`, `Kopi`, `Non Kopi`, `Snack`), kartu produk dengan foto, nama, dan harga sesuai channel; ketuk untuk menambah ke keranjang.
- **Toggle channel Offline / Online:** Harga produk dalam keranjang berubah mengikuti harga channel yang dikonfigurasi.
- **Keranjang:** Tambah/kurangi jumlah, hapus item, **Hapus Semua**, Subtotal, Diskon (persen atau Rp), Total.
- **Nomor Meja, Open Bill, & Status Dapur (F&B/Kafe):**
  - Kasir dapat memilih **`Takeaway`** atau **`Meja 01`–`Meja 15`** (`table_number`).
  - **Simpan Open Bill (`payment_status = 'unpaid'`, `order_status = 'preparing'`):** Menyimpan tagihan berjalan ke `sales` dan mengunci HPP historis item di `sale_items` tanpa mencetak struk lunas atau menambah omzet/kuota pajak terlebih dahulu.
  - **Tambah Menu ke Meja Aktif (Append):** Pesanan tambahan untuk meja yang masih `unpaid` ditambahkan ke `sale_items` pada `sales.id` meja tersebut serta memperbarui `total_revenue`, `total_hpp`, dan `net_profit` di `sales` tanpa membuat tagihan ganda.
  - **Tab Meja Aktif & Dapur:** Menampilkan pesanan `unpaid` atau `preparing` lengkap dengan tombol ubah status dapur sekali klik (`preparing` ↔ `served`), **+ Tambah Menu**, dan **Bayar / Lunasi**.
  - **Pelunasan (Settle Bill):** Mengubah `payment_status` menjadi `'paid'`, mencatat `payment_method`, `cash_received`/`change_amount` (Tunai) atau `payment_ref` (Ref/RRN untuk QRIS/Transfer Bank), lalu menampilkan struk lunas. Hanya transaksi `paid` yang dihitung pada KPI Omzet, Laba, Laporan, dan Meteran Kuota Pajak Rp500 Juta.
- **Pembayaran:** Tunai, QRIS, Transfer Bank; tombol **Simpan Open Bill** dan **Bayar Langsung** (serta pelunasan dari Meja Aktif).
- **Tunai:** Input uang diterima, kembalian otomatis, tidak boleh kurang dari total.
- **QRIS dan transfer:** Dicatat sebagai pembayaran yang dikonfirmasi kasir dengan kolom opsional **Ref / RRN** (`payment_ref`); tidak diklaim terintegrasi dengan payment gateway.
- **Pajak daerah (PBJT):** Baris tambahan di tagihan offline hanya jika diaktifkan di pengaturan pajak, dengan tarif dari profil outlet.
- **Online:** Kasir mencatat nilai pesanan; biaya layanan, ongkir, dan voucher platform tidak dihitung ulang dan tidak ditagihkan ke pembeli. Komisi tercatat sebagai biaya transaksi.
- **Keamanan:** Tampilan kasir tidak memuat HPP atau margin.
- **Skema Kolom Tambahan `public.sales` (`002_open_bill_meja_dapur.sql`):** `table_number text DEFAULT 'Takeaway'`, `payment_status text DEFAULT 'paid' ('unpaid'|'paid')`, `order_status text DEFAULT 'served' ('preparing'|'served')`, `note text`, `payment_ref text`.

**Checkout (satu transaksi atomik):**

1. Validasi keranjang dan harga channel.
2. Hitung HPP terbaru dari resep, hitung total.
3. Simpan header transaksi dan semua item.
4. Kunci snapshot: nama produk, harga jual, HPP, kuantitas, komisi, diskon, total.
5. Buat nomor invoice `INV-YYYYMMDD-XXXX` di database.
6. Tampilkan struk digital (`NETTO.`, Bukti Transaksi, nomor meja, status `LUNAS`/`BELUM BAYAR`, daftar produk, subtotal, diskon, total, detail pembayaran Tunai/QRIS/Transfer, tombol **Salin**, **Cetak Struk**, dan **Baru**).
- **Cetak Struk Thermal 58mm & Tiket Dapur (Dual-Mode: Web Bluetooth ESC/POS + `@media print`):**
  - **Web Bluetooth ESC/POS (`connectBluetoothPrinter` / `writeEscPosChunks`):** mendukung koneksi langsung ke printer thermal 58mm (`000018f0-...`, `0000ff00-...`), pengiriman perintah ESC/POS (`0x1B 0x40`, bold/large highlight untuk judul & nomor meja) secara bertahap (~100 byte/chunk), dan indikator status koneksi di Kasir.
  - **Fallback Otomatis `@media print`:** jika perangkat tidak mendukung Web Bluetooth (mis. Safari iOS) atau printer belum terhubung, otomatis mencetak via `#receipt-print-area` (`@page { size: 58mm auto; margin: 0; }`, monospace `10.5px`, 32 karakter/baris) dan `window.print()`.
  - **Tiket Dapur 32 Karakter (`Cetak Dapur (BT)` / `Cetak 58mm`):** format ringkas tanpa harga berisi `No. Order`, `Meja`, `Status`, `Waktu`, `Kasir`, tabel `MENU` & `QTY`, `Total Item`, dan `Catatan`.

### 7.7 Transactions: Riwayat Transaksi

- Pencarian invoice; filter tanggal, channel, metode pembayaran, dan status; detail transaksi; cetak ulang struk.
- Owner dan Finance melihat semua transaksi beserta harga jual historis, HPP historis, dan laba transaksi.
- Kasir hanya melihat transaksi miliknya tanpa kolom HPP dan laba.
- Pembatalan memakai status `void` atau `refund` dengan alasan; transaksi tidak pernah dihapus permanen. Void dan refund dilakukan Owner atau Finance.

### 7.8 Reports: Laporan

Owner dan Finance: laporan penjualan, laporan HPP, laporan laba rugi sederhana, dan performa produk. Filter harian, mingguan, bulanan, tahunan, dan rentang tanggal; ekspor Excel dan PDF (P1).

| Komponen laba rugi | Perhitungan |
| --- | --- |
| Penjualan bersih | Penjualan dikurangi diskon dan retur |
| HPP | Total biaya produk terjual (snapshot) |
| Laba kotor | Penjualan bersih dikurangi HPP |
| Komisi dan biaya penjualan | Komisi platform dan diskon yang ditanggung penjual |
| Biaya operasional | Pengeluaran operasional yang dicatat |
| Laba operasional | Laba kotor dikurangi komisi dan biaya operasional |

Selama biaya operasional belum dicatat, dashboard memakai label **Laba Setelah HPP**, bukan laba bersih final. Kasir hanya mengakses Laporan Kasir (bagian 2).

### 7.9 Settings: Pengaturan

| Submenu | Isi | Akses |
| --- | --- | --- |
| Profil usaha dan pemilik | Nama, alamat, telepon | Owner, Finance |
| Pengguna dan role | Tambah pengguna, tentukan role (P1) | Owner |
| Channel dan komisi | Channel Offline dan Online, persentase komisi | Owner, Finance |
| Pajak | Jenis wajib pajak, status kelayakan fasilitas, tahun pajak, metode, riwayat omzet, disclaimer, PBJT opsional | Owner, Finance |
| Invoice | Format struk dan nomor | Owner, Finance |
| Preferensi dan profil akun | Tampilan, password | Semua role |

---

## 8. Database dan Logika Sistem

Semua tabel bisnis memiliki `business_id` dan dilindungi RLS. Setiap akun memiliki satu usaha pada versi pertama; struktur `businesses` disiapkan untuk multi-outlet.

| Tabel | Fungsi | Fase |
| --- | --- | --- |
| `profiles` | Identitas pengguna (`id = auth.users.id`) | P0 |
| `businesses` | Identitas dan konfigurasi usaha | P0 |
| `business_members` | `business_id`, `user_id`, `role` (`owner`, `finance`, `cashier`) | P0 |
| `business_settings` | Channel, komisi, ambang margin, profil pajak, PBJT | P0 |
| `ingredients` | Master bahan baku | P0 |
| `products` | Master produk | P0 |
| `product_recipes` | Relasi resep dan bahan | P0 |
| `sales` | Header transaksi | P0 |
| `sale_items` | Detail transaksi dengan snapshot | P0 |
| `audit_logs` | Perubahan harga bahan, resep, dan role | P1 |
| `operating_expenses` | Biaya operasional | P1 |
| `product_recipe_versions` | Riwayat versi resep | P1 |
| `inventory_movements`, `stock_adjustments`, `purchase_*` | Stok, opname, pembelian | P2 |
| `marketplace_settlements` | Settlement dan pajak marketplace | P2 |

### Kolom Utama

| Tabel | Kolom |
| --- | --- |
| `ingredients` | `id`, `business_id`, `name`, `purchase_price`, `purchase_qty`, `purchase_unit`, `base_unit`, `yield_percent`, `net_unit_cost`, `created_at`, `updated_at` |
| `products` | `id`, `business_id`, `name`, `category`, `photo_url`, `batch_yield`, `packaging_cost`, `overhead_cost`, `overhead_type`, `selling_price_offline`, `online_commission_percent`, `is_active`, `created_at`, `updated_at` |
| `product_recipes` | `id`, `business_id`, `product_id`, `ingredient_id`, `qty_used`, `created_at` |
| `sales` | `id`, `business_id`, `cashier_id`, `invoice_number`, `channel`, `payment_method`, `payment_status`, `subtotal`, `discount_amount`, `total_amount`, `total_hpp`, `commission_amount`, `net_profit`, `status` (`completed`, `void`, `refund`), `created_at` |
| `sale_items` | `id`, `business_id`, `sale_id`, `product_id`, `product_name`, `qty`, `unit_price`, `unit_hpp`, `subtotal_price`, `subtotal_hpp`, `created_at` |
| `profiles` (Supabase) / `netto_employees` (`localStorage`) | `id`, `business_id`, `name`, `email`, `password` (prototype `localStorage`), `role` (`owner`, `finance`, `cashier`), `created_at` — menampung akun karyawan terhubung ke usaha melalui `business_id` |

### Catatan Teknis

- `net_unit_cost` boleh berupa generated column karena hanya memakai kolom satu baris. `net_profit`, `subtotal_*`, dan HPP resep tidak boleh generated column yang mengacu ke tabel lain; hitung dalam fungsi database atau RPC saat checkout.
- Simpan penjualan dan item dalam satu transaksi database; jika satu gagal, semuanya dibatalkan.
- Nomor invoice dibuat aman di database, bukan oleh penghitung frontend.
- Kasir membaca produk lewat view atau RPC tanpa kolom HPP dan resep.

---

## 9. Standar Perhitungan

Semua rumus berada di `lib/calculations` (`hpp.ts`, `pricing.ts`, `margin.ts`, `tax.ts`), tidak ditulis ulang per halaman.

| Perhitungan | Rumus | Contoh |
| --- | --- | --- |
| Harga bersih bahan | `Harga beli ÷ (jumlah beli × yield desimal)` | `120.000 ÷ (1.000 × 0,95) = Rp126,3158 per gram` |
| HPP per porsi | `Σ(takaran × harga bersih) ÷ batch yield + kemasan + overhead` | `4.075 + 500 + 500 = Rp5.075` |
| Harga online | `Harga offline ÷ (1 − komisi)` | `15.000 ÷ 0,75 = Rp20.000` |
| Margin | `(Harga jual − HPP) ÷ harga jual × 100%` | `(15.000 − 5.075) ÷ 15.000 = 66,2%` |
| Laba transaksi | `Penjualan bersih − HPP historis − komisi − biaya variabel lain` | `20.000 − 5.000 − 5.075 = Rp9.925` |

Harga online di atas mempertahankan laba rupiah yang sama dengan offline. Jika ada biaya tetap per transaksi atau diskon yang ditanggung merchant, rumus diperluas sesuai skema tersebut.

---

## 10. Keamanan dan Integritas Data

1. **RLS:** Pengguna hanya mengakses usaha yang menjadi anggotanya, berlaku untuk `SELECT`, `INSERT`, `UPDATE`, `DELETE`, dan dibatasi per role (bagian 2).
2. **Kunci rahasia:** `service_role` tidak pernah ada di frontend; operasi penting lewat server atau RPC terotorisasi.
3. **Historical Cost Locking:** Snapshot nama produk, harga, HPP, kuantitas, komisi, diskon, dan total disimpan saat checkout. HPP transaksi lama tidak dihitung ulang dari resep terbaru.
4. **Jejak audit:** Transaksi tidak dihapus; pembatalan memakai `void` atau `refund` dengan alasan.
5. **Autentikasi:** Ikuti pola Supabase SSR; middleware tidak menggantikan otorisasi di server dan RLS.

---

## 11. Responsive dan Standar Interaksi

| Perangkat | Aturan layout |
| --- | --- |
| Mobile `≤ 767 px` | Satu kolom, bottom navigation, KPI dua kolom, tabel menjadi kartu atau tabel horizontal, modal menjadi bottom sheet |
| Tablet `768–1023 px` | Sidebar ringkas, dua kolom |
| Desktop `≥ 1024 px` | Sidebar permanen, layout multi-kolom |
| Desktop `≥ 1440 px` | Lebar konten dibatasi |

- POS di mobile menampilkan katalog dan keranjang bergantian atau lewat drawer; tombol **Bayar Sekarang** selalu terjangkau.
- Setiap halaman memiliki empat kondisi: `loading`, `empty`, `success`, dan `error`. Contoh error: *Gagal menyimpan bahan baku. Periksa koneksi dan coba kembali.*
- Status tidak hanya dibedakan dengan warna; gunakan label dan ikon.

---

## 12. Struktur Project dan Komponen

- **Folder:** `app/(auth)` (`login`, `register`), `app/(main)` (`dashboard`, `ingredients`, `products`, `pos`, `transactions`, `reports`, `settings`), `components`, `lib/supabase`, `lib/calculations`, `lib/validations`, `types`, `hooks`, `supabase/migrations`, `supabase/seed.sql`, `middleware.ts`.
- **Komponen bersama:**
  - `layout`: `Sidebar`, `Topbar`, `MobileNavigation`, `PageHeader`
  - `ui`: `Button`, `Input`, `Select`, `Modal`, `DataTable`, `StatusBadge`, `EmptyState`
  - `dashboard`: `KpiCard`, `SalesChart`, `MarginAlert`, `TaxProgress`
  - `ingredients`: `IngredientForm`, `IngredientTable`
  - `products`: `RecipeBuilder`, `HppSummary`, `PriceSimulator`
  - `pos`: `ProductCatalog`, `Cart`, `Checkout`, `Receipt`
- Sidebar dan navigasi membaca role dari `business_members` untuk menentukan menu yang tampil.
- **Standar:** Server Components secara default, Client Components seperlunya; React Hook Form dengan Zod; format Rupiah; zona waktu `Asia/Jakarta`; grafik CSS/SVG atau library ringan.

---

## 13. Kriteria Penerimaan dan Pengujian

| Modul | Kriteria berhasil |
| --- | --- |
| Login | Registrasi, login, logout berjalan |
| Role | Owner dan Finance melihat semua menu; Cashier hanya Dashboard Kasir, POS, Transactions miliknya, dan Laporan Kasir |
| Ingredients | CRUD berjalan dan yield dihitung benar |
| Products | Resep dapat disusun dari bahan tersimpan |
| HPP | Perubahan harga bahan memperbarui estimasi HPP |
| Pricing | Harga online sesuai komisi |
| POS | Transaksi tersimpan atomik |
| Historical Cost | HPP transaksi lama tidak berubah |
| Dashboard | Omzet dan HPP sesuai transaksi |
| RLS | Data antarusaha tidak dapat diakses |
| Deployment | Aplikasi dapat diakses lewat Vercel |

### Skenario Uji Wajib Sebelum Demo

- [ ] Yield 95%: Rp120.000 per 1.000 gram menghasilkan Rp126,32 per gram.
- [ ] Resep contoh menghasilkan HPP Rp5.075.
- [ ] Harga offline Rp15.000 dengan komisi 25% menghasilkan harga online Rp20.000.
- [ ] Mengubah harga bahan tidak mengubah HPP transaksi lama.
- [ ] Checkout yang gagal di tengah tidak meninggalkan data sebagian.
- [ ] Dua checkout bersamaan menghasilkan nomor invoice berbeda.
- [ ] Pembayaran tunai kurang dari total ditolak; kembalian benar.
- [ ] Pengguna usaha A tidak dapat membaca data usaha B.
- [ ] Kasir membuka `/ingredients`, `/products`, atau laporan keuangan lewat URL: ditolak.
- [ ] Respons API untuk kasir tidak memuat kolom HPP atau margin.
- [ ] Finance dapat mengakses semua menu tetapi tidak dapat mengubah role Owner.
- [ ] Void transaksi tercatat dengan alasan dan tidak menghapus data.

---

## 14. Jadwal Sprint (14–18 Desember 2026)

| Tanggal | Fokus | Deliverable |
| --- | --- | --- |
| 14 Des | Foundation | Setup project, database, Auth, RLS, `business_members` dan role, layout dan sidebar |
| 15 Des | Costing Engine | Ingredients, Products, Recipe Builder, pricing |
| 16 Des | POS Engine | Katalog, keranjang, checkout atomik, invoice, struk, tampilan kasir |
| 17 Des | Dashboard dan Deploy | Dashboard keuangan, Dashboard Kasir, laporan inti, margin alert dasar, deploy Vercel |
| 18 Des | Stabilization | Seeder, simulasi transaksi, uji role dan RLS, UAT, gladi demo |

### Strategi Agar Tidak Melewati Deadline

- Tidak mengerjakan stok, integrasi marketplace, API berbayar, dan multi-outlet.
- Prioritaskan alur bahan → resep → POS → laba.
- Pajak dan laporan lanjutan ditambahkan setelah alur utama stabil.
- Antarmuka kelola pengguna (P1) bisa ditunda; pada MVP role dapat ditetapkan lewat seed atau database.

---

## 15. Definition of Done

- [ ] Pengguna berhasil membuat akun.
- [ ] Bahan baku tersimpan dan HPP produk dihitung otomatis.
- [ ] Harga offline dan online berhasil disimulasikan.
- [ ] Transaksi POS tersimpan dan HPP historis tidak berubah.
- [ ] Dashboard menampilkan hasil transaksi yang benar.
- [ ] Pembatasan akses Owner, Finance, dan Cashier lolos uji.
- [ ] RLS berhasil diuji.
- [ ] Aplikasi berhasil di-deploy ke Vercel.

---

## 16. Asumsi dan Pertanyaan Terbuka

- Seluruh angka mockup adalah simulasi. Mockup menampilkan HPP Rp7.850 untuk Kopi Susu Gula Aren, sedangkan resep contoh menghasilkan Rp5.075; aplikasi selalu memakai hasil perhitungan, bukan angka mockup.
- Mockup memberi label Laba Bersih pada KPI; PRD memakai Laba Setelah HPP sampai biaya operasional dicatat.
- Kasir diasumsikan hanya melihat transaksi miliknya. Apakah kasir boleh melihat total penjualan seluruh outlet?
- Void dan refund diasumsikan hanya untuk Owner dan Finance. Apakah kasir perlu mengajukannya?
- Batas diskon kasir dan kebijakan diskon perlu ditetapkan.
- Peran Admin pada blueprint awal diganti menjadi Finance sesuai arahan terbaru; role aktif sejak MVP.
- Ambang Margin Alert bawaan 25% (blueprint); ambang status Sehat 30%. Perlu satu aturan agar tidak membingungkan.
- Tarif PBJT, PPh Final, dan ambang omzet Rp500 juta bergantung pada profil wajib pajak dan aturan daerah; verifikasi dengan konsultan pajak sebelum dijadikan aturan otomatis.
- Stok, pembelian, dan stock opname ditunda ke P2 sesuai blueprint; desain halamannya sudah dibuat sebelumnya dan dapat dipakai nanti.
