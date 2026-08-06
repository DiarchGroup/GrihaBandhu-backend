-- CreateTable
CREATE TABLE "planner_images" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "floor" TEXT NOT NULL,
    "drawing_type" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL DEFAULT 'image/png',
    "bytes" INTEGER NOT NULL,
    "created_at" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "planner_images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "planner_images_session_id_sort_order_idx" ON "planner_images"("session_id", "sort_order");

-- CreateIndex
CREATE INDEX "planner_messages_session_id_idx" ON "planner_messages"("session_id");

-- AddForeignKey
ALTER TABLE "planner_images" ADD CONSTRAINT "planner_images_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "planner_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

