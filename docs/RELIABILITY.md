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
