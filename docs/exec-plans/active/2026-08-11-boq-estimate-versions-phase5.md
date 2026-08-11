# Plan: BOQ Estimator Phase 5 — Estimate comparison (versions)

**Status:** Active
**Owner:** Unassigned
**Started:** 2026-08-11
**Last updated:** 2026-08-11

## Outcome

An estimate's items and totals can be snapshotted immutably, and two
snapshots compared — totals side by side plus item-level added/removed/
changed differences. Product spec 4.3 row 5: "Compare estimate versions
and approved baseline; estimate_versions stores immutable totals and item
differences."

## Context

- Feature code: new `src/modules/estimates/estimate-version-diff.ts` (pure
  diff function), three new `EstimatesService` methods, one new table.
- Builds on Phases 2–4: a version snapshot is just "the current items +
  BoqTotalsService's totals," captured at a point in time.

## Decision (confirmed with the user before implementation)

- **Decision:** version snapshots are created by an explicit action
  (`POST .../estimates/:id/versions`), not automatically on every item
  edit.
  - **Why:** asked directly, since the spec ties "compare versions" to
    "approved baseline," but approval (Phase 6) doesn't exist yet.
    Auto-snapshotting on every add/remove would produce far too many
    versions to be a meaningful comparison feature. Phase 6's approval will
    call this exact same method to snapshot at approval time — no rework
    needed then.
- **Naming note, not asked separately:** `estimate_versions.snapshot_version`
  is a distinct counter from `estimates.version` — the latter numbers
  separate draft/approved estimate _cycles_ per project (Phase 2), the
  former numbers snapshots taken of _one_ estimate over time. Different
  concepts that happen to share the word "version"; kept as separate
  columns to avoid conflating them.

## Acceptance Criteria

- [x] `estimate_versions` table: immutable, stores subtotal/CGST/SGST/
      IGST/GST/grand total plus a full `items_snapshot_json`.
- [x] `POST .../estimates/:id/versions` snapshots current items+totals,
      `snapshot_version` starts at 1 and increments per estimate.
- [x] `GET .../estimates/:id/versions` lists snapshots, newest first.
- [x] `GET .../estimates/:id/versions/:a/compare/:b` returns both
      snapshots plus `itemsAdded`/`itemsRemoved`/`itemsChanged` (with which
      fields changed per item) — a pure, independently-unit-tested diff
      function, ignoring bookkeeping columns (`sort_order`,
      `calculation_version`, `rate_snapshot_json`) that can differ without
      meaning anything to a PM comparing versions.
- [x] No new permission — `BOQ_CREATE_ESTIMATE` for creating a version,
      `BOQ_VIEW` for listing/comparing, matching every other estimate
      endpoint.
- [x] `pnpm verify` passes (178 unit tests, 12 new).
- [x] Migration applied (`20260811125445_npx_prisma_migrate_dev` — name is
      a harmless typo from the interactive prompt, content is correct;
      `prisma migrate status` confirms 18/18 applied).
- [x] Live e2e verification — 9/9 passing in `test/estimates.e2e-spec.ts`
      (7 pre-existing + 2 new version tests), plus regression checks on
      `materials-catalog` (6/6) and `gst-automation` (5/5).

## Verification

| Command or check                       | Result                                                  |
| -------------------------------------- | ------------------------------------------------------- |
| `pnpm verify`                          | Pass (harness, format, lint, build, 178/178 unit tests) |
| `prisma migrate dev`                   | Pass — migration applied, schema in sync                |
| `pnpm test:e2e -- estimates` (real DB) | Pass — 9/9                                              |

## Handoff

Schema, `estimate-version-diff.ts`, the three new `EstimatesService`
methods, controller endpoints, unit tests, and live e2e verification
against the real database are all complete and passing. One incident
along the way, now fixed: the e2e test's `afterAll` didn't account for
`estimate_versions -> estimates` also being `ON DELETE NO ACTION` (the
same class of oversight as Phase 2's cleanup bug) — the first live run
left one orphaned test organization/project, found and removed via a
one-off cleanup script, and the test's cleanup order fixed (delete
`estimate_versions` before `estimates`). Same open item as Phases 1–4:
nothing has been committed yet.
