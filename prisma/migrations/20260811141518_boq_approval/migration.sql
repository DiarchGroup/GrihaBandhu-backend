-- CreateTable
CREATE TABLE "estimate_change_requests" (
    "id" TEXT NOT NULL,
    "estimate_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "raised_by" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMP(3),
    "resolution_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "estimate_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "estimate_change_requests_estimate_id_status_idx" ON "estimate_change_requests"("estimate_id", "status");

-- AddForeignKey
ALTER TABLE "estimate_change_requests" ADD CONSTRAINT "estimate_change_requests_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "estimates"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "estimate_change_requests" ADD CONSTRAINT "estimate_change_requests_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
