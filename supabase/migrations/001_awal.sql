-- 0. Reset tabel jika diperlukan
drop table if exists public.sale_items cascade;
drop table if exists public.sales cascade;
drop table if exists public.product_recipes cascade;
drop table if exists public.products cascade;
drop table if exists public.ingredients cascade;
drop table if exists public.profiles cascade;
drop table if exists public.businesses cascade;

-- 1. Tabel Usaha (1 Pemilik = 1 Usaha)
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  business_code text unique not null,
  name text not null,
  address text,
  phone text,
  created_at timestamptz default now()
);

-- 2. Tabel Profil & Tim Karyawan (Owner, Kasir, Keuangan)
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid references auth.users(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text,
  full_name text,
  email text unique not null,
  password text,
  password_hash text,
  role text not null check (role in ('owner', 'cashier', 'finance')),
  is_active boolean default true,
  created_at timestamptz default now()
);

-- 3. Tabel Bahan Baku & Penyusutan (Yield)
create table public.ingredients (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  purchase_unit text not null,
  usage_unit text not null,
  conversion_factor numeric not null default 1,
  purchase_price numeric not null default 0,
  yield_percent numeric not null default 100 check (yield_percent > 0 and yield_percent <= 100),
  net_unit_cost numeric not null default 0,
  stock_qty numeric not null default 0,
  created_at timestamptz default now()
);

-- 4. Tabel Produk Jual
create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  category text default 'Menu Utama',
  image_url text,
  total_hpp numeric not null default 0,
  offline_price numeric not null default 0,
  online_price numeric not null default 0,
  platform_fee_percent numeric not null default 20,
  is_active boolean default true,
  created_at timestamptz default now()
);

-- 5. Tabel Resep Produk / Bill of Materials (BOM)
create table public.product_recipes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  qty_used numeric not null default 0,
  subtotal_cost numeric not null default 0
);

-- 6. Tabel Header Transaksi Kasir POS
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  cashier_id uuid references public.profiles(id) on delete set null,
  invoice_number text not null,
  channel text not null default 'offline' check (channel in ('offline', 'online')),
  payment_method text not null check (payment_method in ('Tunai', 'QRIS', 'Transfer Bank')),
  total_revenue numeric not null default 0,
  total_hpp numeric not null default 0,
  net_profit numeric not null default 0,
  cash_received numeric default 0,
  change_amount numeric default 0,
  created_at timestamptz default now()
);

-- 7. Tabel Detail Item Transaksi (Mengunci HPP Historis saat Transaksi)
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  qty integer not null default 1,
  unit_price numeric not null default 0,
  locked_unit_hpp numeric not null default 0,
  subtotal_revenue numeric not null default 0,
  subtotal_profit numeric not null default 0
);

-- Aktifkan Row Level Security (RLS)
alter table public.businesses enable row level security;
alter table public.profiles enable row level security;
alter table public.ingredients enable row level security;
alter table public.products enable row level security;
alter table public.product_recipes enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;

-- Izin akses skema dan tabel ke role anon & authenticated
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;

-- Kebijakan akses tahap pengembangan
create policy "Allow public read/write businesses" on public.businesses for all to anon, authenticated using (true) with check (true);
create policy "Allow public read/write profiles" on public.profiles for all to anon, authenticated using (true) with check (true);
create policy "Allow public read/write ingredients" on public.ingredients for all to anon, authenticated using (true) with check (true);
create policy "Allow public read/write products" on public.products for all to anon, authenticated using (true) with check (true);
create policy "Allow public read/write product_recipes" on public.product_recipes for all to anon, authenticated using (true) with check (true);
create policy "Allow public read/write sales" on public.sales for all to anon, authenticated using (true) with check (true);
create policy "Allow public read/write sale_items" on public.sale_items for all to anon, authenticated using (true) with check (true);
