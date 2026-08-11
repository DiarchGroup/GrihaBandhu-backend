-- AlterTable
-- updated_at gets a DB-level default too (Prisma's @updatedAt only sets it
-- from the client on writes, it has no DB default) so existing rows backfill
-- safely instead of failing NOT NULL on a non-empty table.
ALTER TABLE "boq_lines" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "boq_lines_project_id_sort_order_idx" ON "boq_lines"("project_id", "sort_order");
