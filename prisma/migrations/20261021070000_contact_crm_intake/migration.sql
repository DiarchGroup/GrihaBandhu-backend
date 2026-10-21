-- Authored only: do not apply to shared/production databases as part of this task.
ALTER TABLE "contact_messages"
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'legacy',
  ADD COLUMN "intent" TEXT NOT NULL DEFAULT 'unspecified',
  ADD COLUMN "timeframe" TEXT,
  ADD COLUMN "consent_to_contact" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "idempotency_key" TEXT,
  ADD COLUMN "capture_hash" TEXT,
  ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX "contact_messages_idempotency_key_key" ON "contact_messages"("idempotency_key");
CREATE INDEX "contact_messages_created_at_idx" ON "contact_messages"("created_at");
CREATE TABLE "contact_crm_outbox" (
  "id" TEXT NOT NULL,
  "contact_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lease_until" TIMESTAMP(3),
  "lease_token" TEXT,
  "crm_lead_id" TEXT,
  "last_error_code" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contact_crm_outbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contact_crm_outbox_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contact_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "contact_crm_outbox_contact_id_key" ON "contact_crm_outbox"("contact_id");
CREATE INDEX "contact_crm_outbox_status_created_at_idx" ON "contact_crm_outbox"("status", "created_at");
CREATE TABLE "contact_events" (
  "id" TEXT NOT NULL,
  "contact_id" TEXT NOT NULL,
  "actor_id" TEXT,
  "action" TEXT NOT NULL,
  "before_json" JSONB,
  "after_json" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contact_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contact_events_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contact_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "contact_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "contact_events_contact_id_created_at_idx" ON "contact_events"("contact_id", "created_at");
