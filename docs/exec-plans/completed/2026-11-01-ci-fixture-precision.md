# CI timestamp fixture correction

Status: completed implementation and local verification
Owner: Codex
Started: 2026-11-01
Last updated: 2026-11-01

## Outcome

Repair the nondeterministic timestamp-order acceptance failure without changing product code,
existing migrations or cursor assertions. Publish the tested correction to backend PR82;
GitHub inspection and merging remain the parent agent's responsibility.

## Context

PR82 source ef7f80a stores document and notification created_at fields as TIMESTAMP(3).
The document fixture wrote one-microsecond differences but expected those differences to
survive rounding. At millisecond precision they tie, so random document IDs determine order.
The original suite reproduced four passes and one failure at the strict ordering assertion.
The notification fixture made the same precision assumption; its monotonic IDs concealed it.

## Acceptance criteria

- [x] Keep the original document ordering assertion and equal-timestamp/id pagination coverage.
- [x] Explicitly use TIMESTAMP(6) only in disposable precision fixtures and prove stored fractions.
- [x] Restore migrated TIMESTAMP(3) after each precision scenario/suite, including failure paths.
- [x] Preserve caller/tenant checks, all451 inbox rows, lead cutoff/idempotency/unassigned safeguards.
- [x] Fresh complete persistence gate and full backend verification pass.
- [x] Check compatibility with main9656eb6 without merging a PR or touching production.

## Plan and progress log

- Reproduced the document assertion failure on a genuinely empty PostgreSQL16 fixture after37 migrations.
- Document scenario now checks original precision3, uses fixture-only precision6, asserts exact stored
  fractions000001/000002/000003 and retains the original exact pagination order assertion.
- Inbox fixture verifies451 distinct stored dates with fractions000001 through000451 before exercising
  complete export and native-cursor history. It restores precision3 before closing.
- Focused precision suites passed7 tests; final fresh complete acceptance passed66 tests/13 suites.
- Full pnpm verify passed413 tests/56 suites, build, lint, format and harness; test-inclusive TypeScript passed.
- A temporary local integration tree with main9656eb66ffdfcae4a2d03e1bc1baa4b96c2e8d53 passed
  full verification413/56, persistence66/13 and34 deployment/fixture safety tests. It is not a PR merge.
- SQL inspection confirmed both fixture columns return to timestamp without time zone precision3.

## Decision log

Higher precision belongs to an explicit regression-fixture setup, not a production migration.
Do not sort expected IDs to accommodate rounded timestamps: that would lose the sub-millisecond
regression. Exact stored-fraction assertions prevent silent fixture weakening.
No product/schema/auth/deployment changes are needed. Existing lead cutoff
2026-10-21T13:05:01.909Z, unassigned routing and no outreach remain unchanged.

## Verification and handoff

Full evidence is retained under /workspace/scratch/grihabandhu-feature-completion/nov01.
Native GitHub checks and merging belong to the parent; no merge/deployment is performed here.
New correction commits use user-authorized server@diarchgroup.com without persistent identity or
credential changes. Frontend deployment assertion repair is a separate narrow PR from current main;
its author-before-release ordering and production staging/health/promotion safeguards remain.
