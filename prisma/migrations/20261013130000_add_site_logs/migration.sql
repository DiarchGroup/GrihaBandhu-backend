-- CreateTable
CREATE TABLE "site_logs" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "log_date" DATE NOT NULL,
    "summary" TEXT NOT NULL,
    "labour_count" INTEGER,
    "weather" TEXT,
    "photo_keys" TEXT[],
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_logs_project_id_log_date_idx" ON "site_logs"("project_id", "log_date");

-- AddForeignKey
ALTER TABLE "site_logs" ADD CONSTRAINT "site_logs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
