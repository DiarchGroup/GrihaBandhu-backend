-- AlterTable
ALTER TABLE "boq_lines" ADD COLUMN     "hsn_sac_code" TEXT;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "state" TEXT;

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "site_state" TEXT;
