-- Additive feature migration. Verified only against a disposable fixture database.
ALTER TABLE "users" ADD COLUMN "in_app_notifications" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "analytics_enabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "planner_sessions" ADD COLUMN "last_job_id" TEXT;
ALTER TABLE "planner_images" ADD COLUMN "job_id" TEXT;
CREATE TABLE "project_documents" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT NOT NULL,
  "group_id" TEXT NOT NULL, "version" INTEGER NOT NULL, "supersedes_id" TEXT,
  "request_key" TEXT NOT NULL, "content_hash" TEXT NOT NULL,
  "title" TEXT NOT NULL, "filename" TEXT NOT NULL, "content_type" TEXT NOT NULL,
  "bytes" INTEGER NOT NULL, "storage_key" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'Pending',
  "created_by" TEXT NOT NULL, "review_note" TEXT, "reviewed_by" TEXT,
  "reviewed_at" TIMESTAMP(3), "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_documents_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "project_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "project_documents_project_id_request_key_key" ON "project_documents"("project_id", "request_key");
CREATE UNIQUE INDEX "project_documents_group_id_version_key" ON "project_documents"("group_id", "version");
CREATE INDEX "project_documents_organization_id_project_id_created_at_idx" ON "project_documents"("organization_id", "project_id", "created_at");
CREATE TABLE "user_notifications" (
  "id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL, "event_key" TEXT NOT NULL,
  "category" TEXT NOT NULL, "title" TEXT NOT NULL, "body" TEXT NOT NULL, "resource_path" TEXT NOT NULL,
  "read_at" TIMESTAMP(3), "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "user_notifications_user_id_event_key_key" ON "user_notifications"("user_id", "event_key");
CREATE INDEX "user_notifications_user_id_created_at_idx" ON "user_notifications"("user_id", "created_at");
CREATE TABLE "planner_jobs" (
  "id" TEXT PRIMARY KEY, "organization_id" TEXT NOT NULL, "project_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL, "request_key" TEXT NOT NULL, "input_hash" TEXT NOT NULL,
  "kind" TEXT NOT NULL, "session_id" TEXT NOT NULL, "payload_json" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED', "lease_token" TEXT, "lease_expires_at" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0, "result_json" JSONB, "error_code" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "started_at" TIMESTAMP(3), "finished_at" TIMESTAMP(3),
  CONSTRAINT "planner_jobs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "planner_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "planner_jobs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "planner_jobs_project_id_user_id_request_key_key" ON "planner_jobs"("project_id", "user_id", "request_key");
CREATE INDEX "planner_jobs_status_created_at_idx" ON "planner_jobs"("status", "created_at");
CREATE INDEX "planner_jobs_project_id_user_id_created_at_idx" ON "planner_jobs"("project_id", "user_id", "created_at");
