# Account privacy controls and erasure review

Status: implemented; final full-stack acceptance is recorded in the execution plan.
Verified in code: 2026-10-31.

## Ownership and authorization

`src/modules/account/` owns notification/activity preferences, caller-only account export,
optional activity clearing and erasure-review requests. Authentication derives the subject;
request payloads cannot choose another user. `src/modules/user-action/` validates project and
organization attribution before optional tracking writes. No credential or persistent access
configuration is changed by these flows.

## Authenticated browser cache boundary

Every authenticated server layout supplies `AccountScopeProvider` with its verified user ID.
The protected subtree gets a private QueryClient per authenticated subject and active organization; changing identity cancels and clears
its predecessor, so even project-only query keys cannot display the previous account's cached
permissions or documents. Account query keys additionally include the subject. Late preference
mutations are suppressed after unmount, and optional activity is disabled until the next subject's
persisted preference is verified. Global analytics rechecks consent on the subject event.

## Bounded account export

`GET /api/v1/account/export` validates the caller before returning a private, no-store JSON
attachment. The response streams explicit selected fields from the profile, notifications,
optional sessions/events and erasure-review requests. Shared project files, authored work,
financial/audit rows, authentication secrets, arbitrary activity metadata and other users are
excluded.

History is queried in 200-row pages ordered by immutable record ID. ID-only keyset pagination
handles microsecond timestamps without JavaScript precision loss and never materializes all history
in memory. Export arrays contain their recorded dates but do not promise chronological ordering.
A captured creation-time cutoff prevents later-created history from continually extending the
export. This is a read interval, not a transaction snapshot: edits or clearing during download
can be reflected. The JSON states that consistency boundary.

Only a finished generator emits `complete: true` and `completedAt`. A mid-stream query error
terminates the response; it does not end a truncated export as a successful file. Client disconnect
destroys the source, so no later pages/collections are fetched. Diagnostics report only fixed
failure/cancellation events, using the shared request correlation context; raw errors and account
data are never logged by this stream.

## Activity lifecycle and optional analytics

Persisted activity opt-out, activity clearing, writes and session ending share the account's
activity transaction lock. An ended session is immutable and cannot be silently reactivated.
Repeated end calls retain the original end time/reason; opted-out callers do not rewrite history.

The browser invalidates pending starts when reset, logged out or opted out. An older response
cannot repopulate storage or release a newer request lock. Server-confirmed tracking opt-out
stops further optional requests, and an ended/deleted cached identifier is forgotten. Scope
changes on the same pathname are recorded independently. Re-mounting an already enabled tracker
does not discard its active session. Stale analytics lookup failures cannot override a confirmed
preference event. Logout disables optional scripts before awaiting its network response.

## Erasure-review request lifecycle

This records a real internal request and review; it executes no erasure. Existing account,
project, financial and audit records remain. Retention policy and a separate authorized execution
process are required before any future deletion capability can be added.

- Caller: list own request history, submit a reason with a UUID retry key, and explicitly withdraw
  an active request using its current revision.
- Platform administrator: view the minimal account name/email and request history; record a review
  note with status `REVIEWING` or `AWAITING_POLICY` and the expected revision.
- Allowed statuses: `REQUESTED`, `REVIEWING`, `AWAITING_POLICY`, `WITHDRAWN`. `ERASED`, `COMPLETED`,
  automatic approval, delivery and deletion are intentionally absent from the API contract.
- One active request per account is enforced under a user-scoped advisory transaction lock.
  Identical UUID retries return the persisted request; different payloads conflict. Repeated
  matching review/withdrawal responses are safe to retry. Stale competing revisions conflict.
- Request/review/withdrawal and audit commit together. Audit evidence contains status/revision,
  without duplicating the reason or review note into diagnostic logs.
- Request history uses stable 50-row pages with caller-scoped cursors. Platform queue filters and
  review routes are guarded independently by the backend.

UI paths: `/account-preferences` embeds own requests, and `/platformadmin-privacy` provides the
platform-only triage queue. Errors retain reason/review edits, pending controls prevent repeated
submission, withdrawal requires confirmation and reload reads actual persisted status. No customer
message, provider call or production mutation is part of implementation testing.

## Acceptance

- Focused unit coverage: bounded large/tied history export; explicit selected fields; missing caller;
  mid-stream failure and cancellation; ended/opted-out activity; stale browser requests, cached
  sessions, analytics preference races and immediate logout opt-out.
- Real isolated DB/Nest suite: `test/privacy-requests.workflow-e2e-spec.ts` covers caller/platform
  boundaries, idempotent and concurrent submission, one active request, stale revisions, racing
  review/withdrawal, audit rollback, retained account records and complete cursor history.
- Independent export HTTP acceptance: `test/independent.workflow-e2e-spec.ts` covers real streaming
  and transport failure with the shared disposable fixture.
- Desktop/mobile browser scenario: `e2e/privacy-requests.spec.ts` covers retained failed edits,
  retry/reload, actual platform review, owner confirmation/withdrawal and another account's empty
  history. Root coordinates isolated database/browser leases and records final results.
