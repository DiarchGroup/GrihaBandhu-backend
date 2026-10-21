# Plan: Automatically deliver consented enquiries to CRM

**Status:** Completed (implementation; production acceptance pending)
**Owner:** Backend engineering
**Started:** 2026-10-21
**Last updated:** 2026-10-21

## Outcome

A newly consented public enquiry reaches Diarch360 without a platform administrator pressing sync. Capture remains durable when CRM is unavailable. CRM receives unassigned leads/tasks with a separate validated service actor.

## Acceptance Criteria

- [x] Anonymous HTTP capture feeds a restart-safe bounded dispatcher, using the existing idempotent adapter and fenced DB claims.
- [x] An explicit stable activation cutoff and bounded approved-reference list exclude historical bulk delivery.
- [x] Uncertain failures persist exponential retry times; permanent conflicts/rejections remain for admin review. Manual retry stays privileged.
- [x] Local verification passes: pnpm verify, 360 tests / 45 suites, build, lint, formatting and harness. Remote checks/review follow on the PR.
- [ ] Parent coordinates deployment/activation and public-form-to-CRM production acceptance. No parallel production writes here.

## Decisions

- No schema migration: reuse existing lease_until as retry eligibility time for uncertain rows and lease expiry for sending rows. Pending/uncertain due work and expired leases are rediscovered from PostgreSQL on restart.
- Default automatic delivery off. Enabling requires a fixed UTC cutoff; never use a fresh startup timestamp, which would strand pre-restart pending rows. Old enquiries need exact explicit approval. No real reference is hardcoded in source.
- Poll every 10 seconds, at most 10 rows sequentially; each claim rechecks consent, activation scope, retry readiness and attempt count. Manual admin retries bypass automatic cutoff/backoff deliberately.
- No credentials, tenant routing, production leads or outreach are changed by implementation/tests. Existing production bridge activation is coordinated separately.

## Verification

HTTP-to-worker-to-loopback-adapter tests cover capture idempotency, response loss, persisted backoff, restart, stale leases, competing workers, cutoff/consent, permanent errors and admin retry. Providers are isolated fixtures; production end-to-end proof is pending.

## Handoff

Deploy CRM unassigned-intake correction first, then backend. Parent/operator sets the agreed stable cutoff and separately approved exception references; retains all other historical rows. Existing dedicated secret remains server-only. No migrations are introduced or repeated.

Local setup: generated the current main schema client with bundled Prisma WASM, using a local-only wrapper to skip unused native-engine prefetch while outbound access remained blocked. No generated files, wrapper or dependencies are committed. Existing unrelated design fields caused stale-client build errors before regeneration; final build passes.
