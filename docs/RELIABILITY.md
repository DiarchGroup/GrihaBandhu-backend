# Reliability Expectations

## Startup

- Invalid environment configuration fails before the app accepts traffic.
- Database connectivity is established through `PrismaService`.
- The application exposes a public health route at `/api/v1/health`.

## Request Handling

- The global exception filter owns response shaping; code throws specific Nest
  exceptions rather than constructing ad hoc error envelopes.
- Multi-step writes that must succeed together use a Prisma transaction.
- External callbacks and webhooks should be safe to retry and must not turn a
  duplicate delivery into duplicate domain state.
- HTTP logging must remain free of secrets and session contents.

## Change Verification

- Focused tests should run during implementation.
- `pnpm verify` is the repeatable local and CI gate.
- A database-backed or external-provider workflow that cannot run locally must
  be reported as unverified; unit mocks do not prove integration behavior.

## Known Gaps

Privacy-safe request correlation, queue/storage diagnostic signals and an isolated local workflow stack are now implemented. External metrics/traces/alert delivery and explicit service-level objectives remain separate operational work.
They remain tracked in the [technical debt tracker](exec-plans/tech-debt-tracker.md).

## Audit recovery corrections (2026-10-21)

Manual payment confirmation claims both the due milestone (project and amount included) and the current project budget inside the settlement transaction. Distinct intents cannot settle one milestone twice or overspend a concurrently changing balance.

OTP provider verification is durable before membership provisioning. An authenticated user can retry provisioning for the same verified phone for 30 minutes without consuming the provider code again. Verification claims, demo project creation, role and phone updates commit together; concurrent/lost-response retries return the existing owned project. Legacy consumed rows are not retroactively marked verified. The OTP schema migration was applied during the authorized 2026-10-21 production release. Stub OTP still refuses production; missing AI configuration now returns 503 without promising architect follow-up.

## Automatic production deployment (2026-10-21)

Main pushes deploy after the reusable Quality gate succeeds. The [deployment runbook](deployment.md) documents exact-commit release locking, fresh database/application backups, migration-history checks, Prisma deployment migrations, and local/public health gates. Failed backup/build/migration phases prevent restart; failed health checks fail the workflow without destructive automatic database rollback. Existing read-only preflight remains a separate evidence collector.

## Durable planner and shared request limits

New UI generation/drawing work uses persisted jobs and short polls. Uncertain provider outcomes are never replayed automatically; completed artifacts can reconcile the job. PostgreSQL counters enforce shared fixed-window request limits across backend instances. Apply the two additive 2026-10-29 migrations before application startup in a separately authorized rollout. See [workflow contracts and rollback boundaries](product-specs/persisted-workflows.md).

## Internal workflows and acceptance (2026-10-31)

See [remaining workflow contracts](product-specs/remaining-workflows.md) and [provider-free acceptance commands](testing/workflow-acceptance.md). New internal records never imply external delivery, payment, credential verification, legal signature or erasure. Final-head database and paired browser acceptance are required in addition to unit/build CI.
