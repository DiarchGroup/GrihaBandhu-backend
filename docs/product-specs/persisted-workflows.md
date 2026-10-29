# Persisted documents, notifications, privacy and planner jobs

Verified: 2026-10-29. These workflows use the existing backend, PostgreSQL and private
ObjectStorage. No production rollout or external provider invocation is included in this change.

## Documents

Project members with `project:view` can list/download document versions. `project:edit` permits
PDF/PNG/JPEG uploads up to 5 MiB; the server validates the file signature and media type, derives
the tenant, sanitizes the original filename and serves attachments with private/no-store/nosniff.
`document:approve` permits a pending version's terminal Approved/Rejected review with feedback.
A new immutable version requests a new review and retains the prior version's decision.
Only the latest version can be superseded. UUID request keys make lost-response retries safe;
using a key with different content conflicts. Storage or audit failure cannot report success.
There is no public file URL, deletion endpoint or invented retention policy.

## In-app notifications and account controls

Verified document reviews notify the uploader; completed planner jobs notify their requester.
An internal service creates notifications transactionally with the event. There is no API for
choosing recipients or sending arbitrary messages. The caller alone can page their inbox or
mark its records read. Preferences control future in-app notifications; no email/SMS is sent.

The caller can download their own profile/preferences, notification history and selected optional
activity fields. Exports exclude shared project files, authored work, financial/audit records,
authentication secrets and other users. Activity opt-out is enforced at the backend and ends
active optional sessions. Activity clearing deletes only the caller's optional events/sessions,
serializes with tracking writes and retains audit evidence. Telemetry project/organization
attribution is checked against current authenticated access. The landing preference proxy requires
backend confirmation; unavailable/malformed responses never write a successful preference cookie.
Configured Google analytics scripts load only after authenticated preference confirmation; anonymous
or unavailable preference reads keep them off. Opt-out events take precedence over stale reads.
Full account deletion awaits an agreed shared-record retention policy.

## Durable planner jobs

The browser submits `POST projects/:projectId/ai-planner/jobs/generate` or `jobs/drawings` with a
UUID request key and receives 202 after the job is persisted. GET jobs/status is private to the
requester in the accessible project. Existing permission rules remain in force. PostgreSQL claims
jobs with SKIP LOCKED; workers recheck current project/platform/organization authority before
provider calls. Lookup outages can retry before any provider call. A revoked grant fails the job.

A 15-minute fenced lease is renewed every 20 seconds. Worker polling runs every two seconds when
`PLANNER_JOB_WORKER_ENABLED=true` (default). Expired running work becomes UNCERTAIN and is never
automatically sent to a provider again. Correlation on saved plans/drawings reconciles interrupted
persistence. An owner can close queued/uncertain work; the lease token fences late output. Completed
text/successful floors remain usable if a drawing fails; the UI offers explicit missing-floor work.
Max five unfinished jobs per owner/project and one per session bound accidental duplicate work.

The UI polls short requests and resumes after reload. Stop waiting interrupts only the browser's
wait. Clear starts a new interview; neither action falsely claims provider cancellation. Identical
pending submissions retain a UUID and hashed input signature in sessionStorage (no raw prompts).
Recent jobs display actual status and allow eligible work to be closed. Closed/failed jobs can restore saved preferences without invoking a provider; generation remains an explicit new action. Synchronous legacy endpoints
remain compatible; new UI generation/drawing work uses the durable path.

## Staff construction milestones

The staff project Milestones tab uses the existing construction-stage API. `project:view` permits
reads; `milestone:edit` permits create/edit and explicitly confirmed deletion. These records are
separate from payment milestones. Homeowner views remain read-only. A UUID creation key prevents
duplicate stages on retries, and create/update/delete commit with audit evidence in one transaction.
Form errors retain edits; refresh/reload shows persisted status and display order. Existing legacy
status/date labels remain readable; new UI offers Upcoming, Active and Done.

## Shared abuse controls

The global Nest throttler now uses PostgreSQL fixed-window counters shared by all backend instances.
Existing route limits remain; a hashed policy/key stores no raw request identity. Atomic upserts
serialize concurrent counts and preserve blocks across window expiry. Expired rows are pruned in
bounded batches. Counter failures return generic 503 rather than silently allowing traffic.
This does not choose a reverse-proxy/IP trust policy; existing request identity behavior is retained.

## Truthful drawing metadata

Drawing details use actual artifact IDs, versions, source, status, creation time and byte count.
Missing facts say Not recorded; title-based seeded reviewers, approvals and file sizes are removed.

## Verification and rollout boundary

Run repository verify gates, backend isolated HTTP/DB suites and desktop/mobile browser workflows.
`WORKFLOW_FIXTURE_DATABASE_URL` tests refuse remote hosts and databases other than the disposable
loopback port 5439 `grihabandhu_fixture`. Providers are deterministic fixtures with no external
communications or charges. Backend fixtures compile with `test:fixture:build`; frontend
`playwright.workflows.config.ts` runs the full UI → Nest → PostgreSQL → private disk flow.

Before an authorized deployment: back up through the existing deployment process, apply the two
new additive migrations, generate Prisma, then start the application/worker. Never edit migration
history. Disable the worker flag to pause queue processing. Production storage must be durable/shared
when running multiple nodes; the existing S3 adapter is supported but no credentials were created.
Native Prisma engine download was proxy-blocked here; generated-client and authored SQL behavior
were verified in a disposable real PostgreSQL database. Production migration execution remains pending
separate deployment authorization. CRM activation cutoff, unassigned routing and no-outreach behavior
are untouched.
