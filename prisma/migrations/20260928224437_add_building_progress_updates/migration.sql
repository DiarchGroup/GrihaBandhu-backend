-- CreateTable
CREATE TABLE "building_progress_updates" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "building_progress_updates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "building_progress_updates_project_id_sort_order_idx" ON "building_progress_updates"("project_id", "sort_order");

-- AddForeignKey
ALTER TABLE "building_progress_updates" ADD CONSTRAINT "building_progress_updates_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
