-- Authored only. No existing OTP is backfilled as verified.
ALTER TABLE "otp_verifications" ADD COLUMN "verified_at" TIMESTAMP(3), ADD COLUMN "project_id" TEXT;
