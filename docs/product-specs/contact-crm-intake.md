# Public enquiry and Diarch360 handoff

Last verified: 2026-10-21

## Capture

`POST /api/v1/contact` stays anonymous. The DTO rejects tenant, owner, sales stage and all unknown fields. Name/email/phone are normalized; Indian domestic numbers use +91, other numbers need an explicit country code. Optional source and construction intent are allowlisted self-reported values, not verified campaign attribution. City, plot size and timeframe qualify the enquiry.

The new client supplies a UUIDv4 idempotencyKey. The normalized capture fingerprint and unique key make identical retries return the same `{reference,status:"received"}` receipt; changed payloads return 409. The public response excludes personal details and routing information. Legacy clients without a key still capture, but cannot obtain cross-request idempotency without a stable key.

Capture atomically creates the enquiry, capture event and delivery outbox. Permission to respond and transfer the enquiry is recorded separately from marketing consent; it does not authorize marketing. Legacy/unconsented captures are blocked from handoff. Old records are not backfilled with invented attribution or consent.

## Authorization and sales ownership

Queue, intake history, availability and explicit sync require platform-admin guards and repeat the identity check in services. Tenant admins cannot inspect or select platform enquiries. Public input never chooses the CRM tenant, assignee or pipeline.

Diarch360 is the sales system of record. Its native lead status, assignee, next-follow-up/task, status history and stage events own sales work. GrihaBandhu stores intake and handoff state only; no second sales pipeline or two-way status sync is implied.

## Durable handoff

- `GET /contact`, `GET /contact/crm-status`, `GET /contact/:id/history`.
- `POST /contact/:id/crm-sync` remains an explicit admin retry. Automatic delivery is separately gated by an enabled bridge, `DIARCH360_CRM_AUTO_DISPATCH_ENABLED=true` and an explicit stable UTC `DIARCH360_CRM_AUTO_DISPATCH_FROM`.
- States: pending, sending, uncertain, failed, synced, blocked_consent. Synced means CRM intake acknowledged a stable lead ID, not that a customer received a message.
- A 60-second lease and per-attempt fencing token prevent concurrent/stale completion writes. A worker that loses acknowledgement keeps the same external enquiry reference on retry.
- The adapter uses only the coordinated Diarch360 `/api/internal/grihabandhu/leads` contract. It validates the returned reference/lead ID, rejects redirects, and uses a 10-second timeout. Nonlocal origins require HTTPS.
- Automatic delivery is off by default. The worker polls every 10 seconds in sequential batches of at most 10. It selects consented outbox rows created at/after the fixed activation cutoff, plus at most 20 exact approved `DIARCH360_CRM_AUTO_INCLUDE_REFERENCES`. It never drains other historical rows. Each atomic claim repeats consent/scope/readiness checks and compares the observed attempt count.
- Pending rows and expired sending leases recover on restart. Uncertain failures persist the next eligible time in `lease_until`: 30 seconds, doubling to at most one hour. Permanent conflicts/rejections stay failed for admin review. Synced rows are not sent again. Admin retries intentionally bypass automatic scope/backoff while retaining consent and fencing.
- The admin-only availability endpoint includes activation scope, last poll/error and batch counts without credentials or enquiry text. Per-enquiry state/history remains durable; generic worker logs never print provider errors or personal details. CRM status polling, AI scoring and customer outreach are not added.

## Migration and rollout

The existing contact schema is already deployed. This dispatcher adds no migration and must not repeat the earlier migration rollout. `lease_until` is a retry eligibility timestamp for uncertain rows and a fencing lease expiry for sending rows.

CRM must first deploy its tenant-bound, fingerprinted, transactional intake endpoint with unassigned lead/task creation. Its validated service actor is audit identity, not the business owner. Enablement needs an explicitly approved target origin, dedicated credential, organization and service actor configuration. Never use the public web-form endpoint or shared agent key. No credentials were configured in this task.

## Verification

Service and HTTP tests cover anonymous/unauthorized/foreign-tenant roles, malformed and ownership-injection DTOs, idempotency races, missing consent/configuration, adapter failures and lease fencing. CRM tests cover rollback/retry and existing follow-up task creation without duplicate side effects. Browser tests exercise desktop/mobile contact capture and the admin queue with isolated fixtures.
