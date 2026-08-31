-- AlterTable
ALTER TABLE "boq_lines" ADD COLUMN     "calculation_version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "discount_percent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "margin_percent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rate_snapshot_json" JSONB,
ADD COLUMN     "taxable_amount_inr" INTEGER,
ADD COLUMN     "wastage_percent" INTEGER NOT NULL DEFAULT 0;
