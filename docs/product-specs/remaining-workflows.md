# Remaining project and internal operations workflows

Verified implementation date: 2026-10-31. Final acceptance evidence belongs to the execution plan.
No production activation, customer data change, customer outreach, charges or new credentials
are part of this local implementation. Earlier draft PR73/82 remain unmodified remotely.

## Project consultations and proposals

Authenticated project members can request consultations. Project editors manually record a
schedule, timezone, attendance, assessment or cancellation. An overlap check and optimistic
revision guard protect concurrent scheduling. This is a recorded internal workflow: no calendar
invitation, video meeting, customer attendance evidence or external message is invented.

Staff holding both project:edit and boq:create_estimate may create a proposal from the current
immutable snapshot of a published VERIFIED estimate. Source checks use the same estimate lock
as mutations. Drafts are hidden from homeowners. Content is immutable after publication and
subsequent edits create a new version. Actual authenticated, actively assigned homeowners with
estimate:approve may accept scope, request changes or defer. This records a scope decision,
not a legal signature/contract, payment, project creation or CRM sales-stage update.

## Franchise applications and internal triage

The marketing form persists a real application, accepts an optional UUID retry key and returns
only a safe reference/received receipt. Identical retries do not create additional applications.
Platform administrators can page applications, record unverified qualification/operator notes,
review history and NEW/REVIEWING/INFORMATION_REQUIRED/NOT_PROCEEDING status. Aggregated funnel
counts share a consistent database snapshot. These are internal triage states, not franchise
approval, territory availability or Diarch360 lead stages. No external delivery is performed.

## Contractor roster and project planning

An organization's authorized administrators maintain private roster records and self-reported
availability. Internal review is an operator note; it does not verify a professional credential.
Identity/trade/contact changes invalidate prior internal review unless explicitly reviewed again.
Project editors may record or cancel a PLANNED assignment only for an active, internally reviewed
record belonging to that project organization. This does not contact a contractor, confirm their
acceptance, reserve availability or dispatch anyone. Homeowners see only their project's planning
summary; private contacts, roster notes and operator review notes are excluded.

## Service-package catalog

Platform administrators can draft, revise, explicitly publish and archive package versions with
provided scope, exclusions, terms and optional integer INR price. Publishing requires an explicit
approval assertion and note; no prices, real packages or approvals are seeded. Published content
is immutable, and a new draft leaves the old published offer visible until deliberate replacement.
Public APIs/pages return only currently published fields and use consultation CTAs, with no checkout
or guarantee. Real public offerings still need approved commercial data and a separately authorized
release; this change exercises publication only against synthetic fixture records.

## Privacy and browser identity boundaries

Complete own-account exports stream bounded ID-keyset pages with a captured creation cutoff,
explicit field projection and a final completion marker. Dates remain recorded fields; arrays are
ordered by stable ID rather than reconstructed microsecond timestamps. Errors abort the download
and client disconnect stops later queries. Concurrent deletion/new writes during the read interval
are disclosed; it does not claim a long-lived immutable database snapshot.

The account can persist, view and withdraw an erasure-review request. Platform administrators
record REVIEWING/AWAITING_POLICY decisions with audit/revision checks. Execution is explicitly
unsupported and no erased/completed status exists: shared project, financial and audit records
are retained pending actual policy and authorized execution. See account-controls.md for details.

Authenticated layouts isolate all private React Query caches by account and active organization,
clear/cancel the prior cache and remount private form state when scope changes. Optional analytics
and activity tracking verify persisted preferences, reject stale consent responses and cannot reuse
a previous subject's session. No browser scope value grants backend permission.

## Correctness, recovery and diagnostics

Document history uses bounded scoped filters/cursors and authoritative latest-version flags.
Review/new-version mutations share a group lock; obsolete pending versions cannot gain fresh
approval, while historical terminal review retries remain idempotent. Missing bytes return503
without deleting metadata. Estimate edits, snapshots, publication, approval, rate imports and any
approval-created payment milestone commit with audit together; related catalog/tax reads reuse the
transaction instead of consuming another database connection while holding locks.

Owned status reads recover expired planner leases even without a worker. Unfinished jobs remain
visible beside bounded terminal history; legacy mutators share queue/persistence fencing. Cleanup
removes only proven-unpublished files after ambiguous persistence. Latest bounded transcript
restoration states when older messages exist. Uncertain provider/image requests are not silently
retried or replaced with a second generation call; fallback narrative/cost/Vastu values state when
no assessment exists. Existing model providers are not exercised live in acceptance.

HTTP diagnostics emit a server UUID and fixed route/method/status/duration, not raw URL queries,
bodies, headers, identities or exception text. Storage readiness/operation/stream failures and
planner transition/age signals use fixed privacy-safe codes. Admin operational readiness reports
scoped queue counts and explicit configuration-present/unverified/unconfigured states without
sending any provider request. It does not claim external health or production alerting.

## History, CI and activation limits

Historical planner orphan/timestamp issues have a read-only aggregate audit and staged migration
plan in backend src/modules/ai-planner/audit and README. No historical cleanup, guessed timezone
conversion or production inspection is performed.

Provider-free backend CI adds PostgreSQL migration/HTTP acceptance; frontend CI adds representative
desktop/mobile fixture browser checks. The complete paired UI→Nest→PostgreSQL→private-storage flow
runs locally against exact final code; new paired branch refs cannot run remotely before publication
is authorized. See docs/testing/workflow-acceptance.md for commands and the [completed execution plan](../exec-plans/completed/2026-10-31-remaining-workflows.md) for the full gap matrix and acceptance evidence.

Remaining external activation: email/SMS provider/recipient/consent/template policy; gateway
settlement/refunds; provisioned camera streaming/access/retention; professional credential
verification and real dispatch; actual retention-based erasure/pruning; real approved commercial
terms; legal contract/signature and versioned CRM sales/handoff policy. Existing public enquiry
cutoff 2026-10-21T13:05:01.909Z, idempotency and unassigned routing remain untouched.

## Public policy content

Approved public privacy/service terms have not been supplied. Footer links now offer explicit privacy/service-terms enquiries through the real contact page instead of masquerading as policy pages at the homepage. No legal policy or compliance claim is fabricated; approved disclosure text remains a business-content decision.
