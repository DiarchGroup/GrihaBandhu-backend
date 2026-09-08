-- CreateEnum
CREATE TYPE "ProjectType" AS ENUM ('DEMO', 'REGULAR');

-- AlterTable
ALTER TABLE "projects"
ADD COLUMN "project_type" "ProjectType" NOT NULL DEFAULT 'REGULAR';
