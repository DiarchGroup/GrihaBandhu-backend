ALTER TABLE "design_revisions"
  ADD COLUMN "requested_by" TEXT,
  ADD COLUMN "reviewed_by" TEXT,
  ADD COLUMN "review_note" TEXT,
  ADD COLUMN "reviewed_at" TIMESTAMP(3);
CREATE INDEX "design_revisions_project_id_created_at_idx" ON "design_revisions"("project_id", "created_at");
INSERT INTO "permissions" ("id", "description", "category")
VALUES ('drawing:request_revision', 'Request an included design revision', 'drawing')
ON CONFLICT ("id") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT "id", 'drawing:request_revision' FROM "roles"
WHERE "id" = 'role_client_homeowner' OR "id" IN (
  SELECT "role_id" FROM "role_permissions" WHERE "permission_id" = 'drawing:upload_revision'
)
ON CONFLICT DO NOTHING;
