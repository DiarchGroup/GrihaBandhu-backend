-- CreateTable
CREATE TABLE "estimate_versions" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "estimate_id" TEXT NOT NULL,
    "snapshot_version" INTEGER NOT NULL,
    "subtotal_inr" INTEGER NOT NULL,
    "cgst_inr" INTEGER NOT NULL,
    "sgst_inr" INTEGER NOT NULL,
    "igst_inr" INTEGER NOT NULL,
    "gst_inr" INTEGER NOT NULL,
    "grand_total_inr" INTEGER NOT NULL,
    "items_snapshot_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "estimate_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "estimate_versions_estimate_id_snapshot_version_idx" ON "estimate_versions"("estimate_id", "snapshot_version");

-- AddForeignKey
ALTER TABLE "estimate_versions" ADD CONSTRAINT "estimate_versions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "estimate_versions" ADD CONSTRAINT "estimate_versions_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "estimates"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
