# Documentation Index

Repository-local documentation is the system of record for engineering intent.
When behavior and documentation disagree, verify the code, then update the
document in the same change.

Agent entry points are [AGENTS.md](../AGENTS.md) and
[CLAUDE.md](../CLAUDE.md); both route deeper guidance back to this index.

## Read by Task

| Need                                          | Source of truth                                 |
| --------------------------------------------- | ----------------------------------------------- |
| Code layout, dependencies, contribution rules | [Architecture](ARCHITECTURE.md)                 |
| Product capabilities and route ownership      | [Product specs](product-specs/index.md)         |
| Engineering principles and tradeoffs          | [Core beliefs](design-docs/core-beliefs.md)     |
| Multi-step work and decisions                 | [Execution plans](exec-plans/README.md)         |
| Known architectural and product debt          | [Debt tracker](exec-plans/tech-debt-tracker.md) |
| Current verification posture                  | [Quality scorecard](QUALITY_SCORE.md)           |
| Authentication, tenancy, and data safety      | [Security](SECURITY.md)                         |
| Runtime failure and recovery expectations     | [Reliability](RELIABILITY.md)                   |

Production release and recovery: [Deployment runbook](deployment.md).

## Documentation Rules

- Prefer links to authoritative code over duplicated implementation detail.
- State whether a capability is implemented, partial, planned, or unknown.
- Put durable decisions in design docs; put task-specific decisions in an
  execution plan.
- Update a document in the same change that invalidates it.
- Run `pnpm check:harness` to validate required documents, local links, and
  mechanically enforceable architectural boundaries.
