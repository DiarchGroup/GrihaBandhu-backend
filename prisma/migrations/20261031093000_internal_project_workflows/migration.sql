ALTER TABLE "franchise_applications" ADD COLUMN "request_key" TEXT, ADD COLUMN "input_hash" TEXT;
CREATE UNIQUE INDEX "franchise_applications_request_key_key" ON "franchise_applications"("request_key");
CREATE TABLE "project_consultations" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT NOT NULL,
  "request_key" TEXT NOT NULL, "input_hash" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "requested_at" TIMESTAMP(3), "scheduled_at" TIMESTAMP(3), "duration_minutes" INTEGER,
  "timezone" TEXT NOT NULL DEFAULT 'UTC', "mode" TEXT NOT NULL, "location" TEXT, "note" TEXT NOT NULL,
  "attendance" TEXT, "assessment_json" JSONB, "revision" INTEGER NOT NULL DEFAULT 0,
  "created_by" TEXT NOT NULL, "updated_by" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "project_consultations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "project_consultations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "project_consultations_status_check" CHECK ("status" IN ('REQUESTED','SCHEDULED','COMPLETED','CANCELLED')),
  CONSTRAINT "project_consultations_mode_check" CHECK ("mode" IN ('PHONE','VIDEO','SITE')),
  CONSTRAINT "project_consultations_revision_check" CHECK ("revision" >= 0),
  CONSTRAINT "project_consultations_duration_check" CHECK ("duration_minutes" IS NULL OR "duration_minutes" BETWEEN 15 AND 240)
);
CREATE UNIQUE INDEX "project_consultations_project_id_request_key_key" ON "project_consultations"("project_id","request_key");
CREATE INDEX "project_consultations_organization_id_project_id_status_idx" ON "project_consultations"("organization_id","project_id","status");
CREATE TABLE "project_proposals" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT NOT NULL,
  "group_id" TEXT NOT NULL, "version" INTEGER NOT NULL, "estimate_version_id" TEXT NOT NULL,
  "request_key" TEXT NOT NULL, "input_hash" TEXT NOT NULL, "title" TEXT NOT NULL,
  "scope_text" TEXT NOT NULL, "exclusions_text" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "decision_note" TEXT, "decided_by" TEXT, "decided_at" TIMESTAMP(3), "revision" INTEGER NOT NULL DEFAULT 0,
  "created_by" TEXT NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "project_proposals_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "project_proposals_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "project_proposals_estimate_version_id_fkey" FOREIGN KEY ("estimate_version_id") REFERENCES "estimate_versions"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "project_proposals_status_check" CHECK ("status" IN ('DRAFT','PUBLISHED','ACCEPTED','CHANGES_REQUESTED','DEFERRED','WITHDRAWN')),
  CONSTRAINT "project_proposals_version_check" CHECK ("version" > 0 AND "revision" >= 0)
);
CREATE UNIQUE INDEX "project_proposals_project_id_request_key_key" ON "project_proposals"("project_id","request_key");
CREATE UNIQUE INDEX "project_proposals_group_id_version_key" ON "project_proposals"("group_id","version");
CREATE INDEX "project_proposals_organization_id_project_id_created_at_idx" ON "project_proposals"("organization_id","project_id","created_at");
CREATE TABLE "franchise_reviews" (
  "id" TEXT PRIMARY KEY, "application_id" TEXT NOT NULL, "revision" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'NEW', "note" TEXT NOT NULL DEFAULT '', "qualification_json" JSONB,
  "reviewed_by" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "franchise_reviews_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "franchise_applications"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "franchise_reviews_status_check" CHECK ("status" IN ('NEW','REVIEWING','INFORMATION_REQUIRED','NOT_PROCEEDING')),
  CONSTRAINT "franchise_reviews_revision_check" CHECK ("revision" >= 0)
);
CREATE UNIQUE INDEX "franchise_reviews_application_id_key" ON "franchise_reviews"("application_id");
