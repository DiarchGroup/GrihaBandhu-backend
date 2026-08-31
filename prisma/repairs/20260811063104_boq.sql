-- Recovery for a database where materials.hsn_sac_code existed before Prisma
-- recorded 20260811063104_boq as applied. This is additive only: it preserves
-- existing materials and finishes the schema effect of that migration.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'boq_lines'
      AND column_name = 'updated_at'
  ) THEN
    ALTER TABLE "boq_lines" ALTER COLUMN "updated_at" DROP DEFAULT;
  END IF;
END $$;

ALTER TABLE "materials"
  ADD COLUMN IF NOT EXISTS "hsn_sac_code" TEXT,
  ADD COLUMN IF NOT EXISTS "item_type" TEXT NOT NULL DEFAULT 'MATERIAL',
  ADD COLUMN IF NOT EXISTS "supplier_id" TEXT;

CREATE TABLE IF NOT EXISTS "suppliers" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "contact_info" TEXT NOT NULL DEFAULT '',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "material_rates" (
  "id" TEXT NOT NULL,
  "material_id" TEXT NOT NULL,
  "rate_inr" INTEGER NOT NULL,
  "effective_from" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effective_to" TIMESTAMP(3),
  CONSTRAINT "material_rates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "gst_rates" (
  "id" TEXT NOT NULL,
  "hsn_sac_code" TEXT NOT NULL,
  "rate_percent" INTEGER NOT NULL,
  "effective_from" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effective_to" TIMESTAMP(3),
  CONSTRAINT "gst_rates_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "suppliers_organization_id_idx"
  ON "suppliers"("organization_id");
CREATE INDEX IF NOT EXISTS "material_rates_material_id_effective_from_idx"
  ON "material_rates"("material_id", "effective_from");
CREATE INDEX IF NOT EXISTS "gst_rates_hsn_sac_code_effective_from_idx"
  ON "gst_rates"("hsn_sac_code", "effective_from");
CREATE INDEX IF NOT EXISTS "materials_supplier_id_idx"
  ON "materials"("supplier_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'materials_supplier_id_fkey'
  ) THEN
    ALTER TABLE "materials"
      ADD CONSTRAINT "materials_supplier_id_fkey"
      FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id")
      ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'suppliers_organization_id_fkey'
  ) THEN
    ALTER TABLE "suppliers"
      ADD CONSTRAINT "suppliers_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'material_rates_material_id_fkey'
  ) THEN
    ALTER TABLE "material_rates"
      ADD CONSTRAINT "material_rates_material_id_fkey"
      FOREIGN KEY ("material_id") REFERENCES "materials"("id")
      ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;
END $$;
