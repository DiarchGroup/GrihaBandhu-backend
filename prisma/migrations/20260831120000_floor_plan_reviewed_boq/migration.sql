ALTER TABLE "boq_lines"
  ADD COLUMN "raw_quantity" DOUBLE PRECISION,
  ADD COLUMN "effective_quantity" DOUBLE PRECISION,
  ADD COLUMN "assembly_code" TEXT,
  ADD COLUMN "source_category" TEXT,
  ADD COLUMN "confidence_class" TEXT NOT NULL DEFAULT 'DIRECT',
  ADD COLUMN "line_source" TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "formula_version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "calculation_inputs_json" JSONB,
  ADD COLUMN "is_provisional" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "override_reason" TEXT;

ALTER TABLE "estimates"
  ADD COLUMN "source_type" TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "planner_session_id" TEXT,
  ADD COLUMN "design_revision" TEXT,
  ADD COLUMN "estimate_level" TEXT NOT NULL DEFAULT 'PRELIMINARY',
  ADD COLUMN "input_hash" TEXT,
  ADD COLUMN "input_snapshot_json" JSONB,
  ADD COLUMN "assumptions_json" JSONB,
  ADD COLUMN "rate_book_version" TEXT,
  ADD COLUMN "calculation_version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "confidence_summary_json" JSONB,
  ADD COLUMN "cost_low_inr" INTEGER,
  ADD COLUMN "cost_high_inr" INTEGER,
  ADD COLUMN "exclusions_json" JSONB,
  ADD COLUMN "generated_at" TIMESTAMP(3),
  ADD COLUMN "published_by" TEXT,
  ADD COLUMN "published_at" TIMESTAMP(3),
  ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "estimates_project_id_input_hash_key"
  ON "estimates"("project_id", "input_hash");

ALTER TABLE "estimate_versions"
  ADD COLUMN "input_snapshot_json" JSONB,
  ADD COLUMN "assumptions_json" JSONB,
  ADD COLUMN "rate_book_version" TEXT,
  ADD COLUMN "calculation_version" INTEGER;

CREATE UNIQUE INDEX "estimate_versions_estimate_id_snapshot_version_key"
  ON "estimate_versions"("estimate_id", "snapshot_version");

CREATE TABLE "estimate_rate_books" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "project_id" TEXT,
  "version" TEXT NOT NULL,
  "source_category" TEXT NOT NULL,
  "location" TEXT NOT NULL,
  "effective_date" TIMESTAMP(3) NOT NULL,
  "effective_to" TIMESTAMP(3),
  "approved_by" TEXT,
  "approved_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "estimate_rate_books_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "estimate_rate_items" (
  "id" TEXT NOT NULL,
  "rate_book_id" TEXT NOT NULL,
  "assembly_code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "source_item_code" TEXT NOT NULL,
  "base_rate_inr" INTEGER NOT NULL,
  "adjustment_percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
  CONSTRAINT "estimate_rate_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "estimate_rate_books_organization_id_version_key"
  ON "estimate_rate_books"("organization_id", "version");
CREATE INDEX "estimate_rate_books_organization_id_source_category_location_effective_date_idx"
  ON "estimate_rate_books"("organization_id", "source_category", "location", "effective_date");
CREATE INDEX "estimate_rate_books_project_id_idx"
  ON "estimate_rate_books"("project_id");
CREATE UNIQUE INDEX "estimate_rate_items_rate_book_id_assembly_code_key"
  ON "estimate_rate_items"("rate_book_id", "assembly_code");
CREATE INDEX "estimate_rate_items_assembly_code_unit_idx"
  ON "estimate_rate_items"("assembly_code", "unit");
ALTER TABLE "estimate_rate_items"
  ADD CONSTRAINT "estimate_rate_items_rate_book_id_fkey"
  FOREIGN KEY ("rate_book_id") REFERENCES "estimate_rate_books"("id")
  ON DELETE CASCADE ON UPDATE NO ACTION;
