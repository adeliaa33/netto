-- ============================================================================
-- NETTO POS — Migrasi 003: Sinkronisasi Real-Time Dua Arah & RLS Multi-Role
-- Memastikan Owner, Kasir, dan Keuangan terhubung ke business_id yang sama
-- ============================================================================

-- 1. Indeks performa per business_id untuk seluruh tabel operasional
CREATE INDEX IF NOT EXISTS idx_profiles_business ON public.profiles (business_id);
CREATE INDEX IF NOT EXISTS idx_ingredients_business ON public.ingredients (business_id);
CREATE INDEX IF NOT EXISTS idx_products_business ON public.products (business_id);
CREATE INDEX IF NOT EXISTS idx_product_recipes_business ON public.product_recipes (business_id);
CREATE INDEX IF NOT EXISTS idx_sales_business ON public.sales (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sale_items_business ON public.sale_items (business_id, sale_id);

-- 2. Pastikan RLS aktif dan izin penuh tersedia untuk role anon & authenticated
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.businesses TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ingredients TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_recipes TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sale_items TO anon, authenticated;

-- 3. Aktifkan Supabase Realtime publication pada tabel operasional (idempoten)
DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY['ingredients', 'products', 'product_recipes', 'sales', 'sale_items'];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY tables LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;

-- 4. Segarkan schema cache PostgREST
NOTIFY pgrst, 'reload schema';
