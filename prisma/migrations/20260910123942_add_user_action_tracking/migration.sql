-- CreateTable
CREATE TABLE "user_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "organization_id" TEXT,
    "project_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "session_started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_activity_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "session_ended_at" TIMESTAMP(3),
    "ended_reason" TEXT,
    "last_page" TEXT,
    "last_module" TEXT,
    "last_event_type" TEXT,
    "last_event_name" TEXT,
    "user_agent" TEXT,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_activity_events" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "organization_id" TEXT,
    "project_id" TEXT,
    "event_type" TEXT NOT NULL,
    "event_category" TEXT NOT NULL,
    "page_path" TEXT,
    "module_name" TEXT,
    "feature_name" TEXT,
    "action_name" TEXT,
    "resource_type" TEXT,
    "resource_id" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_activity_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_sessions_user_id_is_active_last_activity_at_idx" ON "user_sessions"("user_id", "is_active", "last_activity_at");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_last_activity_at_idx" ON "user_sessions"("user_id", "last_activity_at");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_session_started_at_idx" ON "user_sessions"("user_id", "session_started_at");

-- CreateIndex
CREATE INDEX "user_sessions_organization_id_last_activity_at_idx" ON "user_sessions"("organization_id", "last_activity_at");

-- CreateIndex
CREATE INDEX "user_sessions_project_id_last_activity_at_idx" ON "user_sessions"("project_id", "last_activity_at");

-- CreateIndex
CREATE INDEX "user_activity_events_user_id_created_at_idx" ON "user_activity_events"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "user_activity_events_session_id_created_at_idx" ON "user_activity_events"("session_id", "created_at");

-- CreateIndex
CREATE INDEX "user_activity_events_event_type_created_at_idx" ON "user_activity_events"("event_type", "created_at");

-- CreateIndex
CREATE INDEX "user_activity_events_module_name_created_at_idx" ON "user_activity_events"("module_name", "created_at");

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_activity_events" ADD CONSTRAINT "user_activity_events_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "user_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_activity_events" ADD CONSTRAINT "user_activity_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_activity_events" ADD CONSTRAINT "user_activity_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_activity_events" ADD CONSTRAINT "user_activity_events_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;
