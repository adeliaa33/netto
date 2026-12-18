# AGENT.md — Aturan Wajib Pengembangan NETTO POS

Dokumen ini adalah panduan wajib yang harus selalu dibaca dan dipatuhi sebelum menulis atau mengubah kode pada proyek **NETTO POS** (*From Net Costing to Net Profit*). Referensi utama: [prd.md](file:///d:/Downloads/AppData%20Antigravity%20IDE/kelas-vibe-coding/prd.md) dan [desain.md](file:///d:/Downloads/AppData%20Antigravity%20IDE/kelas-vibe-coding/desain.md).

---

## 1. Tech Stack & Arsitektur

- **Framework:** Next.js App Router + TypeScript + Tailwind CSS.
- **Backend & Database:** Supabase (PostgreSQL, Auth, Row Level Security / RLS).
- **Form & Validasi:** React Hook Form + Zod (`lib/validations/`).
- **Ikon & Font:** `lucide-react` (outline) dan `Plus Jakarta Sans`.
- **Deployment:** GitHub & Vercel.
- **Zona Waktu & Mata Uang:** `Asia/Jakarta` dan format Rupiah (`Rp`).
- **Pola Komponen:** Gunakan **Server Components** secara default; gunakan `'use client'` hanya jika diperlukan (interaktivitas, state, event handler).

---

## 2. Ruang Lingkup MVP (P0) — Jangan Melebar

- **Fokus P0:** Auth + isolasi usaha (RLS), RBAC (`owner`, `finance`, `cashier`), Master Bahan Baku & Yield, Produk & Resep (BOM) + Kalkulator HPP, Simulator Harga Online, POS & Checkout Atomik (Historical Cost Locking), Dashboard Keuangan & Dashboard Kasir, Riwayat Transaksi.
- **Dilarang di P0:** Jangan membangun modul manajemen stok/opname/pembelian (`P2`), integrasi payment gateway/marketplace API (`P2`), multi-outlet aktif (`P2`), atau manajemen paket langganan.

---

## 3. Keamanan, RBAC, dan Integritas Data

1. **Multi-tenant RLS:** Semua tabel bisnis wajib memiliki `business_id` dan dilindungi kebijakan RLS untuk `SELECT`, `INSERT`, `UPDATE`, dan `DELETE` sesuai keanggotaan di `business_members`.
2. **Kunci Rahasia:** `service_role` **tidak boleh pernah** terekspos di client/frontend. Operasi sensitif wajib berjalan di server atau RPC database terotorisasi.
3. **Pembatasan Role (`owner`, `finance`, `cashier`) — Kepatuhan Mutlak Matriks PRD:**
   - Setiap modifikasi UI maupun logika JavaScript **wajib selalu mematuhi matriks hak akses role** (`owner`, `cashier`, `finance`) dari [prd.md](file:///d:/Downloads/AppData%20Antigravity%20IDE/kelas-vibe-coding/prd.md).
   - `owner` (Pemilik): Akses penuh semua menu, angka finansial, edit info usaha, dan **Manajemen Tim**.
   - `finance` (Keuangan): Akses Dashboard penuh, Bahan Baku, Produk & HPP, Riwayat Transaksi, Laporan, dan Profil Pribadi (**tanpa** Kasir POS, **tanpa** Manajemen Tim, dan info usaha *read-only*).
   - `cashier` (Kasir): Akses **Dashboard terbatas** (hanya Total Penjualan, Jumlah Transaksi, Rata-rata Transaksi; sembunyikan Laba Bersih, Margin, HPP, Margin Alert, dan Kuota Pajak), menu **Produk read-only** (hanya daftar Produk Aktif & harga jual tanpa HPP/margin dan tanpa tombol tambah/edit/hapus/resep), **Kasir POS**, **Riwayat Transaksi** (tanpa HPP/laba), dan **Profil Pribadi** (info usaha *read-only*, tanpa Manajemen Tim). Sembunyikan menu **Bahan Baku** dan **Laporan**.
   - **Proteksi Data Kasir:** Kasir **dilarang keras** menerima atau melihat data `HPP`, `harga bersih bahan`, `resep BOM`, `margin`, `laba`, `komisi`, `pajak/Tax Radar`, `biaya operasional`, dan `laporan keuangan`. Endpoint/view/RPC untuk kasir **tidak boleh** menyertakan kolom-kolom tersebut dalam payload respons.
   - **Proteksi Rute:** Middleware dan pemeriksaan server wajib menolak akses `cashier` ke `/ingredients`, `/products`, `/reports/profit` (atau laporan keuangan), dan `/settings`, lalu mengarahkan ke dashboard kasir.
4. **Historical Cost Locking:**
   - Saat checkout POS, seluruh transaksi dan item disimpan dalam **1 transaksi database atomik** beserta snapshot (`product_name`, `unit_price`, `unit_hpp`, `qty`, `commission_amount`, `discount_amount`, `total_amount`).
   - Perubahan harga bahan atau resep di masa depan **tidak boleh** mengubah HPP atau laba transaksi lama.
   - Nomor invoice (`INV-YYYYMMDD-XXXX`) harus dibuat aman di sisi database.
5. **Audit & Pembatalan:** Transaksi tidak pernah dihapus permanen (*hard delete*). Pembatalan hanya menggunakan status `void` atau `refund` dengan alasan oleh `owner` atau `finance`. Bahan yang sudah dipakai resep tidak dihapus permanen (gunakan nonaktif/soft-delete).

---

## 4. Standar Perhitungan Bisnis

Seluruh rumus perhitungan **wajib terpusat** di `lib/calculations/` (`hpp.ts`, `pricing.ts`, `margin.ts`, `tax.ts`) dan **tidak boleh** ditulis ulang secara terpisah di komponen UI:

1. **Harga Bersih Bahan:** `harga_beli / (jumlah_beli * (yield_percent / 100))`
2. **HPP per Porsi:** `(Σ(takaran * harga_bersih) / batch_yield) + packaging_cost + overhead_per_porsi` (jika overhead bertipe per batch, bagi dengan `batch_yield`).
3. **Rekomendasi Harga Online:** `harga_offline / (1 - (komisi_persen / 100))`
4. **Margin:** `((harga_jual - hpp) / harga_jual) * 100`
   - Indikator status: `Sehat` (`>= 30%`), `Tipis` (`15% – 29.99%`), `Kritis` (`< 15%` dan `>= 0%`), `Rugi` (`< 0%`).
5. **Laba Transaksi:** `penjualan_bersih - hpp_historis - komisi - biaya_variabel_lain`.
   - Selama biaya operasional belum dicatat, gunakan label **Laba Setelah HPP** atau **Estimasi Laba**, bukan *Laba Bersih*.

---

## 5. Aturan Design System & Navigasi (`desain.md`)

### Palet Warna
- **Primary Navy:** `#142B50` (hero header, sidebar desktop, kartu KPI gelap, tombol primer, ikon form).
- **Brand Blue:** `#1D3178` (tautan & aksen sekunder).
- **Accent Orange:** `#F0A522` (CTA utama: *Mulai Transaksi Baru*, *Simpan Bahan*, *Simpan Resep*, *Bayar Sekarang*; indikator tab aktif).
- **Profit Green:** `#16A36A` (laba, status aman/sehat, tren positif).
- **Background:** `#F4F6FA` | **Card Surface:** `#FFFFFF` | **Border:** `#E6EAF1`.

### Tipografi & Komponen
- Font: `Plus Jakarta Sans`, angka finansial memakai `tabular-nums`.
- Radius komponen: `10–16 px`, border tipis `#E6EAF1`, shadow halus, transisi `150–200 ms`.
- **Aksesibilitas Status:** Jangan hanya mengandalkan warna — wajib sertakan **label teks dan ikon**.
- **4 State Halaman Wajib:** Setiap halaman data wajib menangani state `loading`, `empty`, `success`, dan `error` dengan pesan berbahasa Indonesia yang ramah pengguna.

### Penyeragaman Navigasi
- **Mobile (`≤ 767 px`):** Seluruh halaman menu utama Owner/Finance menggunakan **Top Header** (`NETTO POS`, notifikasi, avatar) dan **Bottom Navigation Bar** yang seragam dengan `Dashboard.png` (`Home`, `Bahan`, `Produk`, `Kasir`, `Laporan` dengan garis indikator oranye `#F0A522` di atas tab aktif). Role `cashier` menggunakan gaya visual bottom navigation yang sama namun terbatas pada menu kasir (`Home`, `Kasir`, `Transaksi`, `Profil`).
- **Desktop (`≥ 1024 px`):** Bottom navigation bertransformasi menjadi **Sidebar Navy Permanen** di sisi kiri, disertai Topbar putih, dan layout 2 kolom untuk halaman **Resep/BOM** serta **POS/Kasir**.

---

## 6. Aturan Efisiensi Pengerjaan & Prototype Statis

1. **Penulisan Modular:** Lakukan penulisan atau pembaruan kode secara modular (**1–2 file per giliran**) agar perubahan terkontrol, mudah diverifikasi, dan bebas konflik struktur.
2. **Kondisi Awal Kosongan (Zero Dummy Data):** Jaga kondisi awal aplikasi statis dalam keadaan kosongan tanpa dummy data (angka awal `Rp 0`, daftar/kartu menampilkan *empty state* yang rapi, dan persistensi menggunakan `localStorage`).
3. **Tanpa Live Preview IDE:** **Jangan menyalakan Live Preview internal IDE** saat mengerjakan atau memverifikasi perubahan.
