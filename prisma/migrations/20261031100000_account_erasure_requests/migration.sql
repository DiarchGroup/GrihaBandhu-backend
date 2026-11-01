CREATE TABLE "account_erasure_requests" (
  "id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL, "request_key" TEXT NOT NULL,
  "input_hash" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "reason" TEXT NOT NULL, "revision" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL,
  "reviewed_at" TIMESTAMP(3), "review_note" TEXT, "reviewed_by" TEXT,
  CONSTRAINT "account_erasure_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE CASCADE,
  CONSTRAINT "account_erasure_requests_status_check" CHECK ("status" IN ('REQUESTED','REVIEWING','AWAITING_POLICY','WITHDRAWN')),
  CONSTRAINT "account_erasure_requests_revision_check" CHECK ("revision" >= 0)
);
CREATE UNIQUE INDEX "account_erasure_requests_user_id_request_key_key" ON "account_erasure_requests"("user_id","request_key");
CREATE INDEX "account_erasure_requests_user_id_created_at_idx" ON "account_erasure_requests"("user_id","created_at");
CREATE INDEX "account_erasure_requests_status_created_at_idx" ON "account_erasure_requests"("status","created_at");
