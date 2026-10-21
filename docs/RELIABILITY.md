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

Structured request correlation, metrics, traces, explicit service-level
objectives, and a documented local dependency stack are not yet established.
They remain tracked in the [technical debt tracker](exec-plans/tech-debt-tracker.md).

## Audit recovery corrections (2026-10-21)

Manual payment confirmation claims both the due milestone (project and amount included) and the current project budget inside the settlement transaction. Distinct intents cannot settle one milestone twice or overspend a concurrently changing balance.

OTP provider verification is durable before membership provisioning. An authenticated user can retry provisioning for the same verified phone for 30 minutes without consuming the provider code again. Verification claims, demo project creation, role and phone updates commit together; concurrent/lost-response retries return the existing owned project. Legacy consumed rows are not retroactively marked verified. The new OTP schema migration is authored only. Stub OTP still refuses production; missing AI configuration now returns 503 without promising architect follow-up.

## Manual production deployment boundary (2026-10-21)

The EC2 workflow is workflow_dispatch-only and accepts only a manual main-branch run; normal CI/Quality still run automatically. Merging cannot restart the production service. The deployment workflow intentionally does not apply migrations. Before any later explicit deployment, separately review and apply both new migrations through the normal operational approval process; otherwise contact and OTP code would expect absent columns. No migration or deployment was invoked while establishing this gate.

The separate [read-only preflight](production-preflight.md) collects reviewed migration/catalog and existing backup metadata through existing SSH injection. It cannot apply migrations or approve deployment; unverified runtime, restore and target evidence remains blocked. It requires an authorized manual Actions run after review and merge.
