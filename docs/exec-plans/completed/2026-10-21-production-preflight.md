# Read-only deployment prerequisite evidence

Status: completed (implementation; production execution pending)
Owner: Deployment engineering
Last verified: 2026-10-21

## Outcome

Implement a separately reviewed manual-only metadata collector so an authorized Actions operator can verify deployment prerequisites through existing secret injection. See [operator and security contract](../../production-preflight.md).

## Acceptance criteria

- [x] Main/manual/repository guards and read-only GitHub permissions.
- [x] Fixed target/resource allowlists; no dependency installs or production mutations.
- [x] Sanitized metadata only; secret/customer canaries cannot appear in logs.
- [x] Unverified backup/rollback/target evidence cannot become deployment readiness.
- [x] Final focused and repository verification; draft PR prepared for review.

## Constraints and decisions

User authorized deployment engineering; parent authorized preparation/publication of draft preflight PRs, not merging or production rollout. Reuse existing secrets only. No credentials/grants created, no deployment dispatch, migrations, seeds or provider sends. Native CLI authentication cannot dispatch; after review/merge the user or another authorized operator must manually dispatch the preflight. No input can select arbitrary targets or shell commands.

## Verification

Run `node --test scripts/production-preflight.test.mjs` plus repository-standard verification. Database/API/SSH tests use isolated mocks. Production execution is explicitly not part of code verification.

## Progress

- 2026-10-21: Created isolated feature worktree from reviewed merged main; implemented metadata collector, negative-path tests and guarded workflow.

## Rollback and remaining scope

Revert this additive workflow/tooling if needed; no production/data change to reverse. Actual backups/restore, approved deployment targets, migrations and rollout require evidence and subsequent parent review. Never interpret merge or a metadata query as deployment permission.

## Completion evidence

Focused Node safety suite:10 passed; bash -n passed; YAML parsed and manual/main/repository/read-permission guards verified. pnpm verify passed (328 application tests/43 suites, format/lint/build).

Security self-review: fixed manual/main/repository guard, contents-read only, no arbitrary target/shell input, existing secret injection, no app imports or mutating production command, bounded requests and allowlisted output. SSH target trust and manual restore/rollout remain explicit limitations. No production workflow has been run; merge/deployment await parent review.

Independent review correction: regression tests first failed on optional Git index locking, then passed after both production status calls used --no-optional-locks. No production command was run.
