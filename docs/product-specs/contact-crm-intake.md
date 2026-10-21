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
- `POST /contact/:id/crm-sync` is an explicit admin action, not a scheduled sender.
- States: pending, sending, uncertain, failed, synced, blocked_consent. Synced means CRM intake acknowledged a stable lead ID, not that a customer received a message.
- A 60-second lease and per-attempt fencing token prevent concurrent/stale completion writes. A worker that loses acknowledgement keeps the same external enquiry reference on retry.
- The adapter uses only the coordinated Diarch360 `/api/internal/grihabandhu/leads` contract. It validates the returned reference/lead ID, rejects redirects, and uses a 10-second timeout. Nonlocal origins require HTTPS.
- Live handoff is disabled by default. No background delivery, CRM status polling, AI scoring or customer notifications run from this feature.

## Migration and rollout

The new contact migration is authored and tested in isolated embedded PostgreSQL; it has not been applied to a shared database. Regenerate Prisma after schema changes. Review/apply it through the normal deployment process before enabling the coordinated frontend/backend changes.

CRM must first deploy its tenant-bound, fingerprinted, transactional intake endpoint. Later enablement needs an explicitly approved target origin, dedicated credential, organization and owner configuration. Never use the public web-form endpoint or shared agent key. No credentials were configured in this task.

## Verification

Service and HTTP tests cover anonymous/unauthorized/foreign-tenant roles, malformed and ownership-injection DTOs, idempotency races, missing consent/configuration, adapter failures and lease fencing. CRM tests cover rollback/retry and existing follow-up task creation without duplicate side effects. Browser tests exercise desktop/mobile contact capture and the admin queue with isolated fixtures.
