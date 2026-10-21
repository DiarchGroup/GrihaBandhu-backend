# Plan: Automatic production migrations and deployment

**Status:** Completed
**Owner:** Codex
**Started:** 2026-10-21
**Last updated:** 2026-10-21

## Outcome

Restore main-branch auto deployment with backup, migration and health failure gates.

## Context

User explicitly authorized automatic migrations and main deploys. Existing manual
pipeline omitted migrations. See [deployment runbook](../../deployment.md).

## Acceptance Criteria

- [x] Exact main commit verified before a serialized release.
- [x] Fresh private dump and archive verification before migrations.
- [x] Failed backup, build or migration prevents restart.
- [x] Health failures fail deployment; no destructive automatic data rollback.
- [x] Repository verification completed; publication follows with this change.

## Work

- [x] Add release orchestration and negative-path tests.
- [x] Document recovery and existing SSH trust boundary.
- [x] Validate and prepare the pipeline change for publication.

## Decisions

- Use existing SSH injection and PostgreSQL utilities; add no dependencies.
- Preserve all original working-directory changes in separate checkouts.
- Keep backups until deliberate retention cleanup; never auto-restore live data.

## Verification

`pnpm verify` passed (328 tests / 43 suites), focused release/preflight tests passed (29), YAML parsing and `git diff --check` passed.

## Handoff

Original checkout and local seed script are unchanged. Publication does not deploy until the main-branch change is merged.

## Progress Log

- 2026-10-21: Implemented and verified automatic release gates and recovery runbook.
