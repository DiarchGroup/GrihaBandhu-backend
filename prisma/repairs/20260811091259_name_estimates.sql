-- Recovery for a database where estimates existed before Prisma recorded
-- 20260811091259_name_estimates as applied. This is additive only.

ALTER TABLE "boq_lines"
  ADD COLUMN IF NOT EXISTS "estimate_id" TEXT,
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'APPROVED';

CREATE INDEX IF NOT EXISTS "estimates_project_id_status_idx"
  ON "estimates"("project_id", "status");
CREATE INDEX IF NOT EXISTS "boq_lines_estimate_id_sort_order_idx"
  ON "boq_lines"("estimate_id", "sort_order");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'boq_lines'::regclass
      AND contype = 'f'
      AND conkey = ARRAY[
        (SELECT attnum FROM pg_attribute
         WHERE attrelid = 'boq_lines'::regclass AND attname = 'estimate_id')
      ]::smallint[]
  ) THEN
    ALTER TABLE "boq_lines"
      ADD CONSTRAINT "boq_lines_estimate_id_fkey"
      FOREIGN KEY ("estimate_id") REFERENCES "estimates"("id")
      ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'estimates'::regclass
      AND contype = 'f'
      AND conkey = ARRAY[
        (SELECT attnum FROM pg_attribute
         WHERE attrelid = 'estimates'::regclass AND attname = 'project_id')
      ]::smallint[]
  ) THEN
    ALTER TABLE "estimates"
      ADD CONSTRAINT "estimates_project_id_fkey"
      FOREIGN KEY ("project_id") REFERENCES "projects"("id")
      ON DELETE NO ACTION ON UPDATE NO ACTION;
  END IF;
END $$;
