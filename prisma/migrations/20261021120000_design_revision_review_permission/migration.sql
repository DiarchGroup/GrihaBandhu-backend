-- Legacy homeowner roles/overrides can already carry upload permission.
-- Keep architect review authority independent; preserve existing upload access.
INSERT INTO "permissions" ("id", "description", "category")
VALUES ('drawing:review_revision', 'Review design revision requests and share feedback', 'drawing')
ON CONFLICT ("id") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT "id", 'drawing:review_revision' FROM "roles"
WHERE "id" = 'role_architect_designer'
ON CONFLICT DO NOTHING;
