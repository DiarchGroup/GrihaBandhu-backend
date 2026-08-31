-- AlterTable
ALTER TABLE "materials" ADD COLUMN     "organization_id" TEXT;

-- CreateIndex
CREATE INDEX "materials_organization_id_category_idx" ON "materials"("organization_id", "category");

-- AddForeignKey
ALTER TABLE "materials" ADD CONSTRAINT "materials_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
