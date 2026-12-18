-- ============================================================================
-- NETTO POS — Migrasi 004: Riwayat Versi Resep (Audit Trail) & Pengurangan Stok
-- Aman untuk data lama (idempoten)
-- ============================================================================

-- 1. Tambah kolom pendukung resep pada tabel products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS overhead_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS batch_yield numeric NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS active_recipe_version integer NOT NULL DEFAULT 1;

-- 2. Tambah flag anti double-deduction pada tabel sales
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS stock_deducted boolean NOT NULL DEFAULT false;

-- 3. Tabel Audit Trail / Riwayat Versi Resep
CREATE TABLE IF NOT EXISTS public.recipe_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  version_number integer NOT NULL DEFAULT 1,
  reason text DEFAULT '',
  note text DEFAULT '',
  total_hpp numeric NOT NULL DEFAULT 0,
  overhead_cost numeric NOT NULL DEFAULT 0,
  bom_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  changed_by_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_by_name text DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recipe_versions_prod
  ON public.recipe_versions (business_id, product_id, version_number DESC);

-- 4. Aktifkan RLS & izin akses anon/authenticated
ALTER TABLE public.recipe_versions ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recipe_versions TO anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'recipe_versions' AND policyname = 'Allow public read/write recipe_versions'
  ) THEN
    CREATE POLICY "Allow public read/write recipe_versions"
      ON public.recipe_versions FOR ALL TO anon, authenticated
      USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 5. Daftarkan ke supabase_realtime agar perubahan resep langsung tersinkron
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'recipe_versions'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.recipe_versions;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
