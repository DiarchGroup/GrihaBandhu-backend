# Plan: BOQ Estimator Phase 4 — GST automation

**Status:** Active
**Owner:** Unassigned
**Started:** 2026-08-11
**Last updated:** 2026-08-11

## Outcome

BOQ/estimate totals split GST into CGST+SGST (intra-state) or IGST
(inter-state), resolved per line from its HSN/SAC code and the project's/
organization's state — replacing the flat hardcoded 18% with product spec
4.3 row 4's real requirement. Falls back to the flat rate gracefully
wherever configuration data (HSN/SAC, state, or a gst_rate) is missing, so
nothing that works today breaks while the catalog is incomplete.

## Context

- Feature code: new `src/modules/boq/gst-calculator.service.ts`,
  `src/modules/boq/boq-totals.service.ts`. Extends `organizations`,
  `projects`, `boq_lines` (Phase 1's `gst_rates` table finally gets a real
  consumer).
- Builds on Phases 1–3. `BoqService`/`EstimatesService` now delegate their
  entire totals computation to `BoqTotalsService`.

## Decisions (both confirmed with the user before implementation)

- **Decision:** place of supply for intra-/inter-state determination is the
  **project's site location** (`projects.site_state`), compared against the
  **organization's registered state** (`organizations.state`) — the
  supplier side of the transaction.
  - **Why:** confirmed with the user; matches how GST law treats
    construction/works-contract services (place of supply = site, not the
    billing address), and is the only choice that handles a company
    registered in one state running projects in another — a normal case for
    a construction business.
- **Decision:** a line with no HSN/SAC code, or an HSN/SAC code with no
  configured `gst_rate`, silently falls back to the flat 18% — never a hard
  error.
  - **Why:** confirmed with the user. GST is compliance-sensitive, so this
    was asked explicitly rather than assumed. Erroring would block adding
    catalog materials that predate HSN/SAC tagging (i.e. most of the
    catalog today) or block a line whose HSN code exists but hasn't been
    priced yet — worse than computing at the old flat rate until real data
    is filled in.
- **Decision:** missing state data (either `organizations.state` or
  `projects.site_state` not yet set) defaults to **intra-state**.
  - **Why:** not asked separately — a smaller, same-shaped judgment call as
    the HSN/SAC fallback above (graceful default over a hard block), and
    intra-state is the more common case. State comparison is
    trim+lowercase to avoid false inter-state splits from casing/whitespace
    (no normalized state reference table exists; flagged as a possible
    future improvement, not built now).
- **Decision:** `BoqTotalsService` is the single place both `BoqService`
  and `EstimatesService` compute totals — draft estimates now show real
  subtotal/CGST/SGST/IGST/GST/grandTotal too, not just a bare item list
  (a gap from Phase 2/3 this phase also closes, since it's the same
  calculation applied to the same shape of data).
- **Decision:** `organizations.state` and `projects.site_state` needed a
  place to be set — added `PATCH /organizations/me` (gated by
  `PROJECT_CREATE`, matching `access-tier.util.ts`'s existing "is this
  caller an org admin" proxy — no new permission) and extended
  `CreateProjectDto`/`UpdateProjectDto` with `siteState`.

## Acceptance Criteria

- [x] `organizations.state`, `projects.site_state`, `boq_lines.hsn_sac_code`
      — all additive/nullable.
- [x] `GstRatesService.findApplicable()` resolves the currently-active rate
      for an HSN/SAC code (or null).
- [x] `GstCalculatorService` splits CGST+SGST/IGST per line, falling back
      to 18% when unconfigured, with rounding that keeps cgst+sgst exactly
      equal to each line's total GST (odd rupee to CGST).
- [x] `BoqTotalsService` resolves intra-/inter-state per project and
      aggregates cost (Phase 3) + GST (Phase 4) for a set of lines — used by
      both the approved BOQ and draft estimates.
- [x] `PATCH /organizations/me` and project create/update accept `state`/
      `siteState`.
- [x] `pnpm verify` passes (166 unit tests, 14 new).
- [ ] Migration applied — pending the user running `prisma migrate dev`.
- [ ] Live e2e verification against the real database — pending the
      migration above.

## Verification

| Command or check                                                | Result                                                  |
| --------------------------------------------------------------- | ------------------------------------------------------- |
| `pnpm verify`                                                   | Pass (harness, format, lint, build, 166/166 unit tests) |
| `prisma migrate dev`                                            | Pending                                                 |
| `pnpm test:e2e -- gst-automation` (real DB)                     | Pending migration                                       |
| `pnpm test:e2e -- estimates` / `materials-catalog` (regression) | Pending migration                                       |

## Handoff

Schema, `GstCalculatorService`, `BoqTotalsService`, wiring into
`BoqService`/`EstimatesService`, the org/project state-setting endpoints,
and unit tests are complete and `pnpm verify` is green. A new e2e test
(`test/gst-automation.e2e-spec.ts`) covers intra-state, inter-state, the
HSN/SAC fallback, the missing-state-data fallback, and that draft estimates
get the same totals as the approved BOQ — all pending the migration. Same
open item as Phases 1–3: nothing has been committed yet.
