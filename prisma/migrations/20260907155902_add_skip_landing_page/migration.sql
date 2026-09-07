-- DropIndex
DROP INDEX "estimate_versions_estimate_id_snapshot_version_idx";

-- AlterTable
ALTER TABLE "estimates" ALTER COLUMN "updated_at" DROP DEFAULT;

-- RenameIndex
ALTER INDEX "estimate_rate_books_organization_id_source_category_location_ef" RENAME TO "estimate_rate_books_organization_id_source_category_locatio_idx";
