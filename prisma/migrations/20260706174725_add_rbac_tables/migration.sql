-- CreateEnum
CREATE TYPE "RoleScope" AS ENUM ('PLATFORM', 'ORGANIZATION', 'PROJECT');

-- CreateEnum
CREATE TYPE "OverrideEffect" AS ENUM ('GRANT', 'DENY');

-- CreateEnum
CREATE TYPE "OverrideResourceType" AS ENUM ('PROJECT', 'DOCUMENT', 'PAYMENT', 'CAMERA');

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "scope" "RoleScope" NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" TEXT NOT NULL,
    "permission_id" TEXT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_org_roles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "user_org_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_project_roles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "user_project_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permission_overrides" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "resource_type" "OverrideResourceType" NOT NULL,
    "resource_id" TEXT NOT NULL,
    "permission_id" TEXT NOT NULL,
    "effect" "OverrideEffect" NOT NULL,
    "granted_by" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),

    CONSTRAINT "permission_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_admins" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "granted_by" TEXT NOT NULL,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "reason" TEXT NOT NULL,

    CONSTRAINT "platform_admins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "permissions_category_idx" ON "permissions"("category");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "user_org_roles_user_id_organization_id_idx" ON "user_org_roles"("user_id", "organization_id");

-- CreateIndex
CREATE INDEX "user_org_roles_organization_id_role_id_idx" ON "user_org_roles"("organization_id", "role_id");

-- CreateIndex
CREATE INDEX "user_org_roles_role_id_idx" ON "user_org_roles"("role_id");

-- CreateIndex
CREATE INDEX "user_project_roles_user_id_project_id_idx" ON "user_project_roles"("user_id", "project_id");

-- CreateIndex
CREATE INDEX "user_project_roles_project_id_role_id_idx" ON "user_project_roles"("project_id", "role_id");

-- CreateIndex
CREATE INDEX "user_project_roles_role_id_idx" ON "user_project_roles"("role_id");

-- CreateIndex
CREATE INDEX "permission_overrides_user_id_resource_type_resource_id_idx" ON "permission_overrides"("user_id", "resource_type", "resource_id");

-- CreateIndex
CREATE INDEX "permission_overrides_expires_at_idx" ON "permission_overrides"("expires_at");

-- CreateIndex
CREATE INDEX "permission_overrides_permission_id_idx" ON "permission_overrides"("permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_admins_user_id_key" ON "platform_admins"("user_id");

-- Partial unique indexes: only one ACTIVE assignment per (user, scope, role) at a time.
-- Prisma's schema DSL cannot express a filtered/partial unique index, so these are
-- hand-written here rather than generated. Revoked rows (revoked_at IS NOT NULL) are
-- excluded from the uniqueness check, so a role can be revoked and later re-granted
-- to the same user without hitting a duplicate-key error, while history is preserved.
CREATE UNIQUE INDEX "user_org_roles_active_assignment_key"
  ON "user_org_roles" ("user_id", "organization_id", "role_id")
  WHERE "revoked_at" IS NULL;

CREATE UNIQUE INDEX "user_project_roles_active_assignment_key"
  ON "user_project_roles" ("user_id", "project_id", "role_id")
  WHERE "revoked_at" IS NULL;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_org_roles" ADD CONSTRAINT "user_org_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_project_roles" ADD CONSTRAINT "user_project_roles_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_project_roles" ADD CONSTRAINT "user_project_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_overrides" ADD CONSTRAINT "permission_overrides_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
