-- AlterTable
ALTER TABLE "boq_lines" ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "project_team" ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0;
