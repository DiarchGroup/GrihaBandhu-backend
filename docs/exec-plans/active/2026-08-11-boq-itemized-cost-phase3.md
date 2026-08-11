# Plan: BOQ Estimator Phase 3 — Itemized cost (wastage/margin/discount)

**Status:** Active
**Owner:** Unassigned
**Started:** 2026-08-11
**Last updated:** 2026-08-11

## Outcome

Every BOQ line (direct add or estimate draft item) can carry wastage,
margin, and discount percentages. A versioned, deterministic server-side
calculator computes the taxable amount from them — replacing the flat
`quantity * unit_rate_inr` math with the real itemized calculation product
spec 4.3 row 3 asks for, while keeping GST's flat 18% untouched (Phase 4's
job).

## Context

- Feature code: new `src/modules/boq/boq-calculator.service.ts`, shared by
  `BoqService` and `EstimatesService`.
- Builds on Phase 2 (`2026-08-11-boq-estimates-phase2.md`) — both the direct
  add-line path and the draft-estimate add-item path now go through the same
  calculator.
- Before this change: `subtotal` was `Σ(quantity * unit_rate_inr)`, with no
  way to express wastage, margin, or discount at all.

## Decisions

- **Decision:** `BoqService.buildBoqResponse` always recomputes each line's
  taxable amount fresh from its current columns; it never reads the stored
  `taxable_amount_inr` for live totals.
  - **Why:** the new columns are nullable/defaulted for backward
    compatibility, so a pre-existing row's stored snapshot could be stale or
    absent. Recomputing live means correctness never depends on a backfill,
    and `GET /boq` is correct the instant the migration lands.
  - **Consequences:** `taxable_amount_inr`/`rate_snapshot_json`/
    `calculation_version` are write-time snapshots only (an audit/history
    trail, and the seed for Phase 6's "lock rate snapshots on approval") —
    not the source of truth for anything read today.
- **Decision:** formula order is wastage → margin → discount, each applied
  to the running total, not independently to the original base amount
  (`base = qty * (1+wastage%) * rate`; `+margin%` on `base`; `-discount%` on
  `base+margin`). Documented in `BoqCalculatorService`'s tests with worked
  examples.
- **Decision:** `updateLineQuantity` changed from taking a bare `quantity:
number` to the full `UpdateBoqLineDto`, and switched from an atomic
  `updateMany` to fetch-then-update, because merging a _partial_ update
  (only some of wastage/margin/discount supplied) requires reading the
  line's current values first. This is a real, deliberate behavior/signature
  change to an existing method — no other behavior of the endpoint changed
  (still 404s the same way, still audit-logs, still returns the full BOQ).
- **Decision:** `BoqCalculatorService` is exported from `BoqModule` and
  imported by `EstimatesModule`, rather than duplicated — one calculation
  formula, one place, used by both the staff direct-add path and the draft
  estimate path.

## Acceptance Criteria

- [x] `boq_lines` gains `wastage_percent`/`margin_percent`/`discount_percent`
      (default 0), `calculation_version` (default 1), `rate_snapshot_json`,
      `taxable_amount_inr` — all additive.
- [x] `CreateBoqLineDto`/`UpdateBoqLineDto`/`AddEstimateItemDto` accept the
      three percentages, all optional.
- [x] `BoqService.addLine`/`updateLineQuantity` and
      `EstimatesService.addItem` (both catalog and custom-item branches)
      compute and persist `taxable_amount_inr`/`calculation_version`/
      `rate_snapshot_json`.
- [x] `GET /boq` totals are computed from the calculator, matching plain
      `quantity * rate` exactly when wastage/margin/discount are all 0 (i.e.
      every pre-existing row).
- [x] `pnpm verify` passes (152 unit tests, 15 new).
- [x] Migration applied (`20260811114530_boq_itemized_cost`).
- [x] Live e2e verification against the real database — 7/7 passing,
      including the wastage/margin/discount worked example
      (`taxable_amount_inr = 980`, matching the hand-computed expectation).

## Verification

| Command or check                                        | Result                                                      |
| ------------------------------------------------------- | ----------------------------------------------------------- |
| `pnpm verify`                                           | Pass (harness, format, lint, build, 152/152 unit tests)     |
| `prisma migrate dev`                                    | Pass — migration `20260811114530_boq_itemized_cost` applied |
| `pnpm test:e2e -- estimates` (real DB)                  | Pass — 7/7                                                  |
| `pnpm test:e2e -- materials-catalog` (regression check) | Pass — 6/6, unaffected by this phase                        |

## Handoff

Schema, `BoqCalculatorService`, `BoqService`/`EstimatesService` wiring, DTOs,
unit tests, and a live e2e test against the real, migrated database are all
complete and passing. Same open item as Phases 1–2: nothing has been
committed yet — still on `feat/boq-line-management`, uncommitted.
