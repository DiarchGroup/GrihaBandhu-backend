-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "organization_id" TEXT;

-- Backfill existing demo project with its owning WorkOS organization
UPDATE "projects" SET "organization_id" = 'org_01KWMVQ4H1WXDWM1VHKF938QM7' WHERE "organization_id" IS NULL;

-- AlterTable
ALTER TABLE "projects" ALTER COLUMN "organization_id" SET NOT NULL;

-- CreateIndex
CREATE INDEX "projects_organization_id_idx" ON "projects"("organization_id");
