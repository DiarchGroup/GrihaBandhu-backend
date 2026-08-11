# Plan: BOQ Estimator Phase 6 — Approval, change requests, and export

**Status:** Active
**Owner:** Unassigned
**Started:** 2026-08-11
**Last updated:** 2026-08-11

## Outcome

An estimate can be approved (freezing its items and creating an audit
log + immutable version snapshot), or a client/PM can raise a change
request instead — a "not yet" branch that keeps the estimate editable
until resolved. Approval can optionally create a payment milestone for
the grand total. Product spec 4.3 row 6 ("Client or project manager can
approve estimate... Approval creates an audit log and freezes estimate
items... may optionally create payment milestones") plus the user's
own addition ("review and approve, or raise a request for change, like
a ticket").

## Context

- Feature code: `EstimatesService.approve/requestChanges/
listChangeRequests/resolveChangeRequest`, one new table
  (`estimate_change_requests`), one RBAC fix, one freeze guard added to
  the pre-existing `BoqService`.
- Builds on every prior phase — approval reuses Phase 5's
  `createVersion` directly (calls `this.createVersion(...)` from inside
  `approve()`), and Phase 6's payment-milestone integration reuses the
  existing `PaymentsService.createMilestone` unchanged.
- Export (PDF/Excel): explicitly not built — the spec's own text defers
  it ("can be added later if needed").

## Decisions

- **Decision:** `role_client_homeowner` gains `ESTIMATE_APPROVE`.
  - **Why:** spec 4.3 row 6 says "Client or Project Manager can approve
    estimate," but today only Org Admin/PM/Engineer-Consultant hold it —
    a gap recorded since the very first BOQ roadmap review, now resolved
    because this is the phase that actually implements approval. Existing
    holders are kept (additive only, not a permission reduction).
- **Decision:** `requestChanges` reuses `ESTIMATE_APPROVE` (same actors,
  the other branch of the same decision point); `resolveChangeRequest`
  reuses `BOQ_CREATE_ESTIMATE` (the PM/staff who address the feedback via
  the existing add/removeItem endpoints resolve the ticket the same way).
  No new permission introduced anywhere in this phase.
- **Decision:** only one `OPEN` change request is allowed per estimate at
  a time (matches the minimal "ticket" scope agreed earlier in this
  project — a single request/response pair, not a comment thread).
- **Decision:** approval creates at most one payment milestone, for the
  full grand total, defaulting to `status: 'Locked'` (never immediately
  payable) — the simplest interpretation of "may optionally create
  payment milestones" that doesn't invent a splitting/phasing scheme the
  spec never described. `createPaymentMilestones` defaults to `false`;
  approval never silently creates a milestone.
- **Decision, found during implementation, not in the original design:**
  a line belonging to an `APPROVED` estimate is now rejected by the
  _direct_ `BoqService.updateLineQuantity`/`removeLine` endpoints too
  (409), not just the estimate's own add/removeItem. Without this, the
  staff fast-path could silently bypass the freeze the spec explicitly
  requires. The guard is scoped to lines with a non-null `estimate_id`
  whose estimate is `APPROVED` — a line with no `estimate_id` (the
  ordinary direct-add path) is completely unaffected, since it was never
  part of the approval workflow to begin with.

## Acceptance Criteria

- [x] `estimate_change_requests` table: additive, one new relation each
      on `estimates`/`projects`.
- [x] `POST .../estimates/:id/approve` freezes the estimate (`status:
'APPROVED'`, `approved_by`, `approved_at`) and every child
      `boq_lines` row, creates a version snapshot, optionally creates a
      payment milestone, audit-logs `estimate.approve`.
- [x] Approval is blocked (409) while any change request is `OPEN`, and
      blocked (409) if the estimate is already approved.
- [x] `POST .../request-changes` / `GET .../change-requests` /
      `POST .../change-requests/:id/resolve` implement the ticket
      lifecycle (`OPEN` -> `RESOLVED`).
- [x] Frozen lines reject direct edit/remove (`BoqService`), while
      unrelated (non-estimate) lines are unaffected.
- [x] `role_client_homeowner` can approve/request-changes.
- [x] `pnpm verify` passes (193 unit tests, 15 new).
- [x] Migration applied (`20260811141518_boq_approval`).
- [x] Live e2e verification — 5/5 passing in
      `test/estimate-approval.e2e-spec.ts`, plus regression checks on
      `estimates` (9/9), `materials-catalog` (6/6), `gst-automation` (5/5).

## Verification

| Command or check                                                                   | Result                                                  |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `pnpm verify`                                                                      | Pass (harness, format, lint, build, 193/193 unit tests) |
| `prisma migrate dev`                                                               | Pass — migration `20260811141518_boq_approval` applied  |
| `pnpm test:e2e -- estimate-approval` (real DB, new)                                | Pass — 5/5                                              |
| `pnpm test:e2e -- estimates` / `materials-catalog` / `gst-automation` (regression) | Pass — 9/9, 6/6, 5/5                                    |

## Handoff

Schema, RBAC fix, `EstimatesService`'s four new methods, the
`BoqService` freeze guard, controller endpoints, module wiring
(`PaymentsModule` now exports `PaymentsService`), unit tests, and live
e2e verification against the real database are all complete and
passing. One incident during the live run, now fixed: the e2e test
itself passed literal placeholder strings (`'user_1'`, `'client_1'`,
`'pm_1'`) as `actorUserId`, but `audit_logs.actor_user_id` has a real FK
to `users` — every earlier phase's e2e tests correctly omit
`actorUserId` for this exact reason, and this new test now does too.
The failed run's `afterAll` still cleaned up correctly (verified: zero
orphaned data afterward). This is the last of the six phases from the
original roadmap; export (PDF/Excel) remains deliberately out of scope.
Same open item as every prior phase: nothing has been committed yet.
