# Plan: BOQ Estimator Phase 1 — Material catalog foundation

**Status:** Active
**Owner:** Unassigned
**Started:** 2026-08-11
**Last updated:** 2026-08-11

## Outcome

The material catalog can describe labor/equipment/package items alongside
materials, tag HSN/SAC codes, attribute a supplier, and keep an append-only
rate history — the foundation product spec section 4.3 ("Material catalog")
requires before the later itemized-cost/GST-automation/estimate phases can be
built. No existing BOQ or materials behavior changes.

## Context

- Feature code: `src/modules/materials/`, new `src/modules/suppliers/`,
  new `src/modules/gst-rates/`.
- Spec: product spec section 4.3 BOQ Estimator, row 1 "Material catalog" —
  "Admin manages materials, labor items, equipment, packages, units,
  HSN/SAC, GST" / technical details "material_catalog, material_rates,
  gst_rates, units, suppliers. Rates have effective_from/effective_to."
- This is Phase 1 of a six-phase roadmap mapped 1:1 to spec 4.3's six rows
  (material catalog → selection → itemized cost → GST automation → estimate
  comparison → approval/export), agreed with the user before implementation.
- Before this change: `materials` had no item-type discriminator, no
  HSN/SAC, no supplier, and a single scalar `rate_inr` with no history.
  `boq_lines.material_id` is already nullable (supports free-text lines,
  unaffected by this change).

## Decisions

- **Decision:** `materials` gets a single `item_type` discriminator
  (`MATERIAL | LABOR | EQUIPMENT | PACKAGE`, default `MATERIAL`) rather than
  four sibling tables.
  - **Why:** avoids quadruplicating catalog visibility/ownership logic for
    types that share every other field.
  - **Consequences:** if labor/equipment/packages later need type-specific
    fields, this table gains more nullable columns rather than forking.

- **Decision:** `materials.rate_inr` stays as the synced "current price";
  `material_rates` is a new, separate append-only history table. Every write
  to the current rate (via `create`, `update`, or the new `addRate`) closes
  the prior open-ended `material_rates` row (`effective_to = now`) and
  inserts a new one.
  - **Why:** every existing reader of `materials.rate_inr`
    (`BoqService.addLine`, `GET /materials`) keeps working with zero change;
    the spec's "rates have effective_from/effective_to" is satisfied by the
    new table without a destructive rewrite of the scalar column.
  - **Consequences:** the two must stay in sync — any future direct write to
    `materials.rate_inr` that bypasses `MaterialsService` would desync them.

- **Decision:** `gst_rates` is **not** organization-scoped, and its write
  endpoint is gated by `@RequirePlatformAdmin()`, not `MATERIAL_MANAGE`.
  - **Why:** an HSN/SAC GST rate is government-mandated and shared by every
    tenant. Gating it with the org-scoped `MATERIAL_MANAGE` permission would
    let any single organization's admin silently change tax data every other
    organization's estimates depend on — a cross-tenant write hazard caught
    during implementation, not present in the original roadmap sketch.
  - **Consequences:** an org admin cannot self-serve a missing HSN/SAC code;
    they'd need a platform admin to add it. Read access remains open to any
    authenticated caller (materials/estimate calculators need to resolve a
    rate).

- **Decision:** `suppliers` is a new, organization-scoped table
  (`organization_id` required, no shared/platform-wide row concept), with
  `materials.supplier_id` as `ON DELETE SET NULL`.
  - **Why:** unlike materials, the spec gives no indication suppliers are
    ever shared across tenants; `SET NULL` avoids reintroducing the
    reference-counting/409 dance `MaterialsService.remove` already has to do
    for `boq_lines` — supplier is descriptive metadata, not load-bearing for
    calculations.

## Acceptance Criteria

- [x] `materials` gains `item_type`, `hsn_sac_code`, `supplier_id` — all
      additive, defaulted/nullable, no existing row needs backfill.
- [x] New tables `suppliers`, `material_rates`, `gst_rates` exist and are
      purely additive (no existing table altered beyond the additive columns
      above).
- [x] `POST/PATCH /materials` accept the new optional fields; a `supplierId`
      referencing another organization's supplier (or a nonexistent one)
      404s before any write.
- [x] `POST /materials/:id/rates` and `GET /materials/:id/rates` expose rate
      history; creating a rate closes the previous open-ended entry.
- [x] `suppliers` CRUD is organization-scoped and gated by
      `MATERIAL_MANAGE`, mirroring `MaterialsController`'s shape.
- [x] `gst-rates` read is open to any authenticated caller; write requires
      `@RequirePlatformAdmin()`.
- [x] `pnpm verify` passes.
- [ ] Migration applied to the target database (not yet run — see Handoff).

## Verification

| Command or check                                            | Result                                                                                                |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `pnpm verify`                                               | Pass (harness, format, lint, build, 122/122 tests)                                                    |
| `pnpm prisma:generate`                                      | Pass                                                                                                  |
| `pnpm prisma:migrate` (creates + applies the dev migration) | **Not run** — pending confirmation the configured `DATABASE_URL` is safe to run `migrate dev` against |

## Handoff

Schema, services, controllers, module wiring, and unit tests are complete
and `pnpm verify` is green. **No migration has been created or applied** —
the local `.env` `DATABASE_URL` points at a remote AWS RDS host, not an
obviously-disposable local database, so `prisma migrate dev` (which both
generates and applies a migration) was intentionally not run without
explicit confirmation. Next action: confirm whether that database is safe
for `migrate dev`, or whether the migration should instead be created against
a local/disposable database and applied to shared environments via
`prisma migrate deploy` per this repo's established practice.
