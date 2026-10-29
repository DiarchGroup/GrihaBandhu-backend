# Persisted project workflows and account controls

Status: completed
Owner: Codex
Created: 2026-10-29
Last updated: 2026-10-29

## Outcome

Complete independently implementable document, in-app notification, privacy and durable planner
workflows using existing PostgreSQL, storage, permission and backend process boundaries.
Continue on feat/feature-completion-20261029 after the verified first batch. No production
mutations, deployments, customer outreach, external service setup or paid provider tests.

## Scope and decisions

- Documents: PDF/PNG/JPEG up to 5 MiB; validate bytes; project:view reads, project:edit uploads,
  document:approve reviews. Versioned immutable files with pending/approved/rejected review.
  No hard deletion or retention policy invented. Server-derived tenant and idempotent upload key.
- Notifications: private persisted in-app inbox, mark-read and own preferences. Only events from
  verified document/planner workflows; no email/SMS or recipient selection API.
- Privacy: own account export, optional activity tracking preference, clear own optional activity
  history. No claim of full regulatory compliance or deletion of financial/audit/project records.
- Planner jobs: PostgreSQL queue, short submit/poll requests, fenced leases/heartbeats,
  resumable UI. No automatic replay of a provider call with an uncertain outcome.
- Construction milestones: connect the existing staff tab to recorded stages, preserve homeowner read-only access, make mutations atomic with audit and safe creation retries.
- Shared abuse controls: PostgreSQL fixed-window counters and bounded expired-row cleanup; no new service.
- Attribution: organization/project attribution must be checked against the authenticated caller.
- New schema requires an append-only migration and regenerated client. Native schema-engine
  download remains proxy-blocked; additive SQL was validated against a disposable local DB
  and the regenerated Prisma schema, following the existing authored-migration precedent.

## Plan

- [x] Persist document versions, downloads, review and audit; integrate project library UI.
- [x] Persist notifications/read state/preferences and connect real internal events.
- [x] Add scoped privacy export/activity controls and repair preference false-success/attribution.
- [x] Add durable planner queue/worker/status and integrate interrupted/reloaded UI.
- [x] Add shared PostgreSQL request limits and atomic staff construction milestone management.
- [x] Verify final gates, real isolated DB acceptance and desktop/mobile browser flows.

## Acceptance criteria

- Unauthorized, cross-tenant and wrong-user reads/mutations are denied before file/data access.
- Lost/repeated uploads and jobs are idempotent; payload mismatches conflict.
- File write or database/audit failures never yield false success; prior versions remain intact.
- Notification and export access is caller-only; tracking opt-out is enforced by the backend.
- Jobs are durable before acknowledgment, claim once, keep status across reload and do not
  silently repeat uncertain provider calls; terminal results can be reconciled from persisted work.
- Error, empty, repeated, interrupted, reload and negative authorization flows are tested.

## Verification

Both repository verify gates; isolated real PostgreSQL/Nest/storage acceptance; Playwright desktop
and mobile against loopback fixtures. Use synthetic identities/files only. Existing intake/revision
regressions remain covered. No external providers or shared databases.

## Progress log

- 2026-10-29: Full remaining gap map posted in thread text. Rechecked clean feature branches,
  storage/permission/schema boundaries and confirmed native engine download proxy HTTP 403.
- 2026-10-29: Completed persisted workflows, shared limits, staff milestones and truthful drawing metadata. Verified final gates and isolated acceptance; preserved production safeguards.

## Decision log

- In-app notifications, conservative upload limits, scoped exports, additive migrations and a
  PostgreSQL queue are ordinary implementation choices within the authorized feature request.
  External delivery, retention-based hard deletion, gateway/streaming/CRM policy remain decisions.

## Risks and rollback

Apply additive migration before running new endpoints/workers. No existing migrations are edited.
Disable job polling to contain worker issues. Retain immutable versions and audit records.

## Results

The independently implementable continuation is complete. The broader feature map remains active
for external-service and business-policy dependencies; no placeholder is counted as completed.

- Frontend `npm run verify`: harness, 404 tests across 51 files, production build and TypeScript
  pass. The repository has no standalone frontend lint gate.
- Backend `pnpm verify`: harness, formatting, ESLint, production build and 363 tests across 45
  suites pass. Seven pre-existing design-test lint warnings remain; new/changed files are clean.
- Full backend `tsc --noEmit --incremental false -p tsconfig.json` passes, including tests.
- Real Nest/PostgreSQL/private-disk acceptance: 20 tests across three suites pass. Tests cover
  unauthenticated/cross-scope/wrong-user denial; signature/size/storage errors; repeated uploads,
  immutable versions/reviews and audit rollback; preferences/export/activity controls; attributed
  telemetry; concurrent job claims, revoked access, safe authorization lookup retry, uncertain
  work/reconciliation/late-write fencing; shared counter concurrency and expiry; milestone retries
  and atomic mutation/audit. All DB suites reject remote/shared targets.
- New full-stack browser suite: 8/8 desktop/mobile scenarios pass against the actual fixture Nest
  app, PostgreSQL and private disk: document failure/retry/download/version/review/reload; own
  inbox/read state/preferences/export/clear; stopped/reloaded planner work with one execution;
  explicit uncertain-job close/preferences restore/new attempt; milestone retained edits and
  persisted create/edit/confirmed deletion. APIs/providers/identities/files are synthetic.
- Existing feature browser suite: 14/14 desktop/mobile scenarios pass. Design revision browser
  regression: 2/2 pass, including actual catalog metadata in the detail modal and no seeded
  reviewers, approvals or sizes. Total browser acceptance: 24 passing scenarios.
- Both additive migrations were applied only to the disposable loopback PostgreSQL fixture;
  Prisma client generation succeeds with the bundled WASM path. Native schema-engine download
  remains network-proxy HTTP 403, so native migration CLI execution is unverified here.
- Source inspection confirms no contact/outbox changes, historical intake replay, assignment
  changes or outreach. The activation cutoff remains `2026-10-21T13:05:01.909Z` and new CRM
  leads/tasks remain unassigned. No live WorkOS/OpenAI/Twilio/CRM calls or production writes.
- Visual inspection includes mobile document version/review history and desktop/mobile saved
  planner/account screens. Ignored screenshots and logs are retained as local test evidence.

## Remaining rollout and product dependencies

No production deployment, push, PR or merge is authorized or performed. A separately approved
release must use the existing backup/migration process, apply the two new migrations and use
shared durable storage for multiple nodes. `PLANNER_JOB_WORKER_ENABLED=false` pauses processing.
External provider behavior, real identity configuration and production migrations are unverified.

Still open: approved email/SMS delivery contract; online gateway/settlement/refunds; provisioned
camera streaming/access; verified contractor roster/availability/dispatch; retention-based full
account deletion/storage pruning; published commercial packages/paid revisions; and Diarch360
ownership/schema decisions for consultation/proposal/franchise/qualification/funnel expansion.
These dependencies do not prevent the completed in-app workflows. See the active full gap map.
