# Audit workflow fixes

Status: completed
Owner: Codex
Created: 2026-10-21
Last updated: 2026-10-21

## Outcome

Repair milestone contracts, make unavailable operations honest, and provide a persisted public enquiry and platform-admin intake and one-way Diarch360 handoff workflow.

## Context

Latest main matches the supplied audit pins. Work is isolated to cloud clones on fix/audit-workflows-20261021. See the repository architecture and security guides.

## Scope

- Milestone route, payload and permissions, including denial cases.
- Anonymous consultation capture and platform-admin lead queue, history and updates.
- Remove confirmed misleading operational success and AI fallback claims.
- Inspect manual payment settlement and OTP recovery with isolated mocks only.
- No deployment, shared database changes, seeds, provider sends, external CRM integration or merge.

## Acceptance criteria

- Milestone writes use nested project routes and milestone:edit; foreign scope is denied.
- Capture returns a stable reference and supports retry idempotency without disclosing contact data.
- Public input cannot select tenant, owner or stage. Queue and updates retain platform-admin access.
- Diarch360 owns stage, assignment and next action; intake and handoff history remain visible in GrihaBandhu.
- Unavailable capabilities never report successful persistence or provider delivery.

## Plan

- [x] Repair and test milestone contract and fail-closed proxy authorization.
- [x] Implement coordinated capture, fenced outbox, native CRM follow-up and admin visibility, with unapplied migrations.
- [x] Contain false-success operations; reproduce and repair multiple-intent settlement and OTP provisioning recovery.
- [x] Run focused checks and repository verification; record limitations and reviewable commits.

## Verification

Focused isolated unit/HTTP contract tests, desktop/mobile browser journeys against mocks, then repository verify gates. No production configuration is loaded.

## Progress log

- 2026-10-21: Read repository instructions; verified source pins and clean clones. Native Git works; shell gh token check fails, connector access succeeds.

## Decision log

- 2026-10-21: Intake remains platform-admin-only. After explicit integration approval, sales state is owned by Diarch360; a dedicated tenant-bound CRM endpoint replaces local sales edits.

## Risks and rollback

Schema changes require explicit later deployment coordination; migrations are authored only. Roll back feature commits together across frontend/backend. Provider integrations remain mocked or unavailable.

## Completion evidence

- Backend `pnpm verify`: passed format, lint, build and 328 tests (43 suites); isolated clean environment and external egress blocked.
- Coordinated frontend `npm run verify`: passed 333 tests, production build and typecheck.
- CRM backend: 593 tests; docs/harness and affected verification passed. Final root-workspace check is recorded in the CRM plan.
- Browser: desktop/mobile consultation retry and admin intake states passed with isolated fixtures; screenshots retained in cloud test-results.
- Both new SQL migrations passed isolated embedded PostgreSQL validation, including legacy preservation, uniqueness, foreign keys and rollback. Neither was applied to a shared database.
- Payment multiple-intent settlement and OTP recovery each had a failing regression before repair. Payment settlement now claims due milestone and budget; verified demo provisioning is bounded, retryable and idempotent.

## Remaining limits

Live delivery stays disabled and unconfigured. Coordinated deployment, separately approved credentials and routing, migration application, real PostgreSQL/Mongo replica-set integration, and live provider checks were not performed. Mongo intake requires transactions. The blocked Prisma schema-engine download was not bypassed; client generation used bundled WASM and the authored SQL was checked in an independent embedded PostgreSQL instance.
