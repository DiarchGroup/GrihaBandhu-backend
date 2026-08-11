# Plan: BOQ Estimator Phase 2 — Material selection (draft estimates)

**Status:** Active
**Owner:** Unassigned
**Started:** 2026-08-11
**Last updated:** 2026-08-11

## Outcome

A project can hold draft estimates: catalog materials or free-text custom
items can be added to a draft before it's final, without touching the
existing BOQ view. Product spec section 4.3, row 2 ("Estimate draft stores
selected item IDs and free-text custom items with approval workflow").

## Context

- Feature code: new `src/modules/estimates/`; one existing file touched,
  `src/modules/boq/boq.service.ts` (`buildBoqResponse` filter).
- Builds directly on Phase 1 (`docs/exec-plans/active/2026-08-11-boq-material-catalog-phase1.md`)
  — reuses `MaterialsService.findOne`'s tenant-visibility rule exactly as
  `BoqService.addLine` already does.
- Before this change: `boq_lines` had no concept of draft vs. approved —
  every row counted toward the BOQ's totals immediately.

## Decisions

- **Decision:** extend `boq_lines` in place (`estimate_id`, `status`) rather
  than a parallel `estimate_items` table.
  - **Why:** `boq_lines.material_id` was already nullable, meaning the
    schema already tolerated a line with no catalog backing — free-text
    custom items need no new table, just a label/category/unit/rate
    supplied directly instead of derived from a material.
  - **Consequences:** `BoqService.buildBoqResponse` needed exactly one new
    `where` clause (`status: 'APPROVED'`) to keep draft items out of the
    live BOQ view. Every pre-existing row defaults to `'APPROVED'`, so nothing
    about today's BOQ behavior changes.
- **Decision:** the existing direct `POST/PATCH/DELETE /projects/:projectId/boq`
  endpoints are untouched and keep creating `status: 'APPROVED'` rows
  immediately — they are a parallel, staff-only fast path, not replaced by
  the draft-estimate flow.
- **Decision:** a free-text custom item accepts a staff-supplied
  `customRateInr` — the one deliberate exception to "never accept a
  client-supplied rate." There is no catalog row to derive a price from for
  a custom item, and only staff holding `BOQ_CREATE_ESTIMATE` (Org
  Admin/PM/Site Supervisor) can reach this endpoint — never the client.
- **Decision:** no new permission — `BOQ_CREATE_ESTIMATE` gates all
  estimate/item mutations, `BOQ_VIEW` gates reads, matching the existing BOQ
  endpoints' actors exactly.

## Acceptance Criteria

- [x] `estimates` table (`DRAFT`/`APPROVED` status, versioned per project).
- [x] `boq_lines` gains `estimate_id`/`status`, defaulted so existing rows
      are unaffected.
- [x] `POST /projects/:id/estimates` starts a draft at version 1, then
      increments per project.
- [x] `POST /projects/:id/estimates/:id/items` accepts a catalog `materialId`
      (server-derived label/category/unit/rate, identical to
      `BoqService.addLine`) or a free-text custom item — never both, never
      neither (400 either way).
- [x] Draft items are invisible to `GET /projects/:id/boq` until approved
      (Phase 6, not built yet).
- [x] Editing a non-draft estimate 409s.
- [x] `pnpm verify` passes (137 unit tests).
- [x] Migration applied (`20260811091259_name_estimates`, per
      `prisma migrate status`).
- [x] Live e2e test against the real database
      (`test/estimates.e2e-spec.ts`), 6/6 passing.

## Verification

| Command or check                                        | Result                                                   |
| ------------------------------------------------------- | -------------------------------------------------------- |
| `pnpm verify`                                           | Pass (harness, format, lint, build, 137/137 unit tests)  |
| `prisma migrate dev` (run by the user)                  | Pass — migration `20260811091259_name_estimates` applied |
| `pnpm test:e2e -- estimates` (real DB, self-cleaning)   | Pass — 6/6                                               |
| `pnpm test:e2e -- materials-catalog` (regression check) | Pass — 6/6, unaffected by this phase                     |

## Handoff

Schema, `EstimatesService`/`Controller`/`Module`, unit tests, and a live e2e
test are complete and passing against the real database. One incident during
verification, now fixed: the e2e test's `afterAll` initially assumed
`boq_lines`/`estimates` cascade-delete with their project, but both relations
are `ON DELETE NO ACTION` (matching every other project-child table) — the
first live run left an orphaned test organization/project in the database
when cleanup threw. That data has been removed (verified via a one-off
cleanup, since deleted) and the test's cleanup order fixed (delete
`boq_lines`/`estimates` explicitly before the project). No other test run
leaves orphaned data.

Same open item as Phase 1: the pre-existing, uncommitted BOQ line-management
work and both catalog-foundation and estimates changes are still sitting
together, uncommitted, on `feat/boq-line-management` — commit-split decision
still pending the user's call.
