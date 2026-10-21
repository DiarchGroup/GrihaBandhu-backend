# Audit workflow fixes

Status: active
Owner: Codex
Created: 2026-10-21
Last updated: 2026-10-21

## Outcome
Repair milestone contracts, make unavailable operations honest, and provide a persisted public enquiry and platform-admin lead follow-up workflow.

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
- Lead updates have stage, self-ownership, next action and history, with concurrency checks.
- Unavailable capabilities never report successful persistence or provider delivery.

## Plan
- [ ] Repair and test milestone contract and fail-closed proxy authorization.
- [ ] Implement coordinated capture and lead follow-up API/UI, with an unapplied migration.
- [ ] Contain confirmed false-success operations and inspect settlement/recovery risks.
- [ ] Run focused checks and repository verification; record limitations and reviewable commits.

## Verification
Focused isolated unit/HTTP contract tests, desktop/mobile browser journeys against mocks, then repository verify gates. No production configuration is loaded.

## Progress log
- 2026-10-21: Read repository instructions; verified source pins and clean clones. Native Git works; shell gh token check fails, connector access succeeds.

## Decision log
- 2026-10-21: Leads remain platform-level intake accessible only to platform admins. Owner actions claim/release derive identity from the authenticated caller; no public tenant routing or invented CRM.

## Risks and rollback
Schema changes require explicit later deployment coordination; migrations are authored only. Roll back feature commits together across frontend/backend. Provider integrations remain mocked or unavailable.
