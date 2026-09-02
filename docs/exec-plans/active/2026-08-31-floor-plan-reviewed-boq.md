# Plan: Floor Plan to Reviewed BOQ

**Status:** Implemented; QS calibration pending
**Owner:** Codex
**Started:** 2026-08-31
**Last updated:** 2026-09-01

## Outcome

A homeowner first reviews floor-plan quantity requirements, selects a relevant
catalog material for each material requirement, and only then creates a
traceable preliminary estimate. An admin can review and publish it, after which
the homeowner can approve it into the official BOQ or request changes.

## Context

This extends the existing estimates, BOQ, material-rate, planner-session,
snapshot, and change-request capabilities. Generated floor-plan images are not
measurement inputs; the estimator uses confirmed dimensions and deterministic,
versioned formulae.

## Acceptance Criteria

- [x] Planner-derived drafts are idempotent, project-scoped, and visible to both roles.
- [x] Quantity preview creates no estimate and final generation requires explicit catalog choices.
- [x] Generated items record formula, confidence, rate, and assumption provenance.
- [x] Only an admin-published estimate can be approved into the official BOQ.
- [x] Regeneration supersedes unapproved planner drafts without changing an approved BOQ.
- [x] Backend verification and frontend build/typecheck/focused tests pass.
- [ ] Calibrate against 20 QS-reviewed local projects before launch.

## Work

- [x] Add persisted estimator provenance and workflow state.
- [x] Add deterministic calculation, generation, recalculation, override, and publish APIs.
- [x] Add homeowner generation and admin review/publish UI.
- [x] Separate quantity takeoff from catalog-material selection.
- [x] Add approved supplier/PWD/CPWD rate-book imports and resolution hierarchy.
- [x] Update product documentation and verification evidence.

## Progress Log

- 2026-08-31: Reconciled the existing frontend estimate contracts with the current backend.
- 2026-08-31: Implemented generation, provenance, overrides, recalculation, publication, rate books, and concurrency guards.
- 2026-08-31: Backend verification passed with 221 tests; frontend build, typecheck, and 180 non-database tests passed.
- 2026-09-01: Added a non-persisting quantity preview and mandatory user material selection before estimate creation.

## Decisions

- **Decision:** Reuse `estimates` and `boq_lines` instead of creating a second BOQ model.
  - **Why:** Approval, versioning, tax, material rates, and change requests already use them.
  - **Consequences:** New workflow values remain compatible with legacy `DRAFT` and `APPROVED` rows.
- **Decision:** Use typed formula functions and the existing material catalog in v1.
  - **Why:** Inputs are already structured; image/CAD takeoff is a separate future capability.
  - **Consequences:** Structural and MEP quantities are visibly parametric or provisional.
- **Decision:** Keep takeoff preview transient instead of adding a separate table.
  - **Why:** Recomputing deterministic quantities at final submission avoids stale drafts and duplicate storage.
  - **Consequences:** No estimate or BOQ line exists until all required catalog materials are selected and validated.

## Verification

| Command or check         | Result                                                  |
| ------------------------ | ------------------------------------------------------- |
| Focused backend tests    | Pass, 44 estimate tests                                 |
| Frontend tests/typecheck | Pass, 180 tests and typecheck                           |
| `pnpm verify`            | Pass, 221 tests                                         |
| `npm run verify`         | RDS integration suite unreachable; build/typecheck pass |

## Handoff

Apply migration `20260831120000_floor_plan_reviewed_boq` before enabling the UI.
Do not label estimates construction-ready until a QS completes the 20-project
calibration gate and the resulting category error ranges are recorded.
