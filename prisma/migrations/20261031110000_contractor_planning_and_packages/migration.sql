CREATE TABLE "contractor_roster" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "request_key" TEXT NOT NULL, "input_hash" TEXT NOT NULL,
  "name" TEXT NOT NULL, "trade" TEXT NOT NULL, "city" TEXT NOT NULL, "contact_details" TEXT, "notes" TEXT,
  "availability" TEXT NOT NULL DEFAULT 'UNKNOWN', "internal_review" TEXT NOT NULL DEFAULT 'NOT_REVIEWED',
  "review_note" TEXT, "status" TEXT NOT NULL DEFAULT 'ACTIVE', "revision" INTEGER NOT NULL DEFAULT 1,
  "created_by" TEXT NOT NULL, "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "contractor_roster_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "contractor_roster_availability_check" CHECK ("availability" IN ('UNKNOWN','AVAILABLE','UNAVAILABLE')),
  CONSTRAINT "contractor_roster_review_check" CHECK ("internal_review" IN ('NOT_REVIEWED','REVIEWED')),
  CONSTRAINT "contractor_roster_status_check" CHECK ("status" IN ('ACTIVE','INACTIVE') AND "revision" > 0)
);
CREATE UNIQUE INDEX "contractor_roster_organization_id_request_key_key" ON "contractor_roster"("organization_id","request_key");
CREATE INDEX "contractor_roster_organization_id_status_internal_review_idx" ON "contractor_roster"("organization_id","status","internal_review");
CREATE TABLE "contractor_plans" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT NOT NULL, "contractor_id" TEXT NOT NULL,
  "request_key" TEXT NOT NULL, "input_hash" TEXT NOT NULL, "notes" TEXT, "status" TEXT NOT NULL DEFAULT 'PLANNED',
  "revision" INTEGER NOT NULL DEFAULT 1, "created_by" TEXT NOT NULL, "cancelled_by" TEXT, "cancel_note" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(3) NOT NULL, "cancelled_at" TIMESTAMPTZ(3),
  CONSTRAINT "contractor_plans_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "contractor_plans_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "contractor_plans_contractor_id_fkey" FOREIGN KEY ("contractor_id") REFERENCES "contractor_roster"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "contractor_plans_status_check" CHECK ("status" IN ('PLANNED','CANCELLED') AND "revision" > 0)
);
CREATE UNIQUE INDEX "contractor_plans_project_id_request_key_key" ON "contractor_plans"("project_id","request_key");
CREATE INDEX "contractor_plans_organization_id_project_id_status_idx" ON "contractor_plans"("organization_id","project_id","status");
CREATE TABLE "service_package_versions" (
  "id" TEXT PRIMARY KEY, "group_id" TEXT NOT NULL, "version" INTEGER NOT NULL, "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "request_key" TEXT NOT NULL, "input_hash" TEXT NOT NULL, "title" TEXT NOT NULL, "description" TEXT NOT NULL,
  "scope_text" TEXT NOT NULL, "exclusions_text" TEXT NOT NULL, "terms_text" TEXT NOT NULL, "price_inr" INTEGER,
  "revision" INTEGER NOT NULL DEFAULT 0, "approval_note" TEXT, "published_by" TEXT, "published_at" TIMESTAMP(3),
  "created_by" TEXT NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "service_package_versions_status_check" CHECK ("status" IN ('DRAFT','PUBLISHED','ARCHIVED') AND "revision" >= 0 AND "version" > 0),
  CONSTRAINT "service_package_versions_price_check" CHECK ("price_inr" IS NULL OR "price_inr" >= 0)
);
CREATE UNIQUE INDEX "service_package_versions_request_key_key" ON "service_package_versions"("request_key");
CREATE UNIQUE INDEX "service_package_versions_group_id_version_key" ON "service_package_versions"("group_id","version");
CREATE INDEX "service_package_versions_status_created_at_idx" ON "service_package_versions"("status","created_at");
