-- ============================================================================
-- NETTO POS — Migrasi 002: Open Bill (Tagihan Berjalan), Nomor Meja & Status Dapur
-- Aman untuk data transaksi lama (default: Takeaway, paid, served)
-- ============================================================================

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS table_number text NOT NULL DEFAULT 'Takeaway',
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'paid',
  ADD COLUMN IF NOT EXISTS order_status text NOT NULL DEFAULT 'served',
  ADD COLUMN IF NOT EXISTS note text DEFAULT '',
  ADD COLUMN IF NOT EXISTS payment_ref text DEFAULT '';

-- Tambahkan constraint check secara idempoten
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sales_payment_status_check'
  ) THEN
    ALTER TABLE public.sales
      ADD CONSTRAINT sales_payment_status_check
      CHECK (payment_status IN ('unpaid', 'paid'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sales_order_status_check'
  ) THEN
    ALTER TABLE public.sales
      ADD CONSTRAINT sales_order_status_check
      CHECK (order_status IN ('preparing', 'served'));
  END IF;
END $$;

-- Pastikan indeks performa untuk query meja aktif & antrean dapur
CREATE INDEX IF NOT EXISTS idx_sales_open_bill
  ON public.sales (business_id, payment_status, order_status);

-- Pastikan RLS aktif dan izin akses anon/authenticated mencakup SELECT, INSERT, UPDATE, DELETE
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sale_items TO anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'sales' AND policyname = 'Allow public read/write sales'
  ) THEN
    CREATE POLICY "Allow public read/write sales"
      ON public.sales FOR ALL TO anon, authenticated
      USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'sale_items' AND policyname = 'Allow public read/write sale_items'
  ) THEN
    CREATE POLICY "Allow public read/write sale_items"
      ON public.sale_items FOR ALL TO anon, authenticated
      USING (true) WITH CHECK (true);
  END IF;
END $$;

-- Segarkan schema cache PostgREST agar kolom baru langsung terbaca API
NOTIFY pgrst, 'reload schema';
