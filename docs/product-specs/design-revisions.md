# Design revision requests

Last verified: 2026-10-21

Homeowners with `drawing:request_revision` can submit a drawing type and 3–5000 character description on `/designs`. Request permission does not grant architect review authority. The permission is added to existing homeowner roles by a deployment migration; no production seed is needed.

Each project includes three requests. Every persisted request counts, including completed/rejected requests. A project row lock serializes submissions; retry keys prevent the same submission using another slot. Paid revisions are unavailable online and the form collects no payment. Response times vary; there is no promised deadline.

Homeowners see persistent request history and architect feedback on Designs. Assigned architects with `drawing:review_revision` review requests in the project's Floor Plans tab. The queue refreshes every 30 seconds while active and offers manual refresh. Review states are Submitted → In review → Completed/Rejected; staff may also complete/reject directly from Submitted. Feedback is required and visible to the homeowner. Closed requests cannot be reopened. Stale review updates return 409 instead of overwriting another reviewer.

`GET /api/v1/projects/:projectId/designs/revisions` requires `drawing:view`. POST on that path requires `drawing:request_revision`; PATCH `/:revisionId` requires `drawing:review_revision`. Every path verifies project access, reviews scope the revision ID to that project, and writes and audit entries commit together. No email/SMS notifications or automatic drawing changes are performed. Completed feedback should explain changes and where the updated drawing is available.

Ship the backend migration and APIs before the frontend through the existing production release pipelines. The migration adds nullable review metadata and the permission mapping, preserving old requests. Legacy clients without retry keys continue to work.

Review permission is granted to the built-in architect role. Existing upload grants on legacy homeowner roles or overrides are preserved and never confer review authority.
