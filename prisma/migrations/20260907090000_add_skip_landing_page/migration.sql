-- Migration: add skip_landing_page to users
-- Note: On very large tables, prefer a low-lock rollout: add nullable column,
-- backfill non-null values, then set NOT NULL and DEFAULT. For simplicity this
-- migration adds the column with a default so existing rows immediately see
-- the default value.

ALTER TABLE "users" ADD COLUMN "skip_landing_page" boolean NOT NULL DEFAULT false;
