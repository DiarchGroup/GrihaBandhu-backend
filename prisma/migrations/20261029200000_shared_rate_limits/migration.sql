CREATE TABLE "request_rate_limits" (
  "key_hash" TEXT NOT NULL,
  "total_hits" INTEGER NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "blocked_until" TIMESTAMPTZ(6),
  CONSTRAINT "request_rate_limits_pkey" PRIMARY KEY ("key_hash")
);
CREATE INDEX "request_rate_limits_expires_at_idx" ON "request_rate_limits"("expires_at");
