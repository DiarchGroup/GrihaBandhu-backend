# Grihabandhu Backend Agent Guide

This file is the map, not the manual. Follow the linked sources of truth and
keep them aligned with behavior when a change makes them stale.

## Start Here

1. Read [the documentation index](docs/README.md).
2. Read [the architecture guide](docs/ARCHITECTURE.md) before changing code.
3. Check [active execution plans](docs/exec-plans/active/README.md) and
   [known debt](docs/exec-plans/tech-debt-tracker.md).
4. Inspect `git status --short --branch`; preserve unrelated user changes.

## Project Facts

- NestJS 11, TypeScript, Prisma 7, PostgreSQL, and WorkOS AuthKit.
- Use `pnpm` only. Never use npm or yarn.
- All normal API routes live under `/api/v1`; WorkOS callback and Swagger are
  explicit exceptions.
- `src/app.module.ts` is the composition root.
- `src/modules/` owns business capabilities.
- `src/infrastructure/` owns external-system adapters.
- `src/common/` owns reusable framework concerns and must not import modules.
- Services use `PrismaService` directly; do not add a repository layer.

## Working Loop

1. Establish the current behavior and relevant source-of-truth documents.
2. For a multi-step or cross-cutting change, copy
   [the execution-plan template](docs/exec-plans/TEMPLATE.md) into `active/`.
3. Make the smallest coherent change, including tests and documentation.
4. Run focused tests while iterating.
5. Before handoff, run `pnpm verify`.
6. Move a finished plan to `completed/` with its decisions and result intact.

## Non-negotiable Boundaries

- Controllers translate HTTP and delegate; no Prisma or business decisions.
- Services own business logic and data access.
- Validate HTTP input with class-based DTOs and `class-validator`.
- Derive tenant ownership from the authenticated caller, never request bodies.
- Scope every organization-owned read and write by `organization_id`.
- Use permission decorators for protected operations and `@Public()` only for
  intentionally unauthenticated routes.
- Record state-changing actions through `AuditLogService`.
- Read environment variables only in `src/config/app.config.ts` inside `src/`.
- Schema changes include a new migration and regenerated Prisma client.
- Never edit generated Prisma code or an existing migration.
- Never commit secrets or `.env`.

## Definition of Done

- Acceptance criteria are demonstrably met.
- Unit/e2e coverage is added or updated for changed behavior.
- Swagger decorators describe changed endpoints.
- Architecture, product, security, reliability, or debt docs are updated when
  the source of truth changed.
- `pnpm verify` passes, or the exact environmental blocker is reported.

## Deeper References

- [Architecture and contribution rules](docs/ARCHITECTURE.md)
- [Product capability map](docs/product-specs/index.md)
- [Core engineering beliefs](docs/design-docs/core-beliefs.md)
- [Quality scorecard](docs/QUALITY_SCORE.md)
- [Security invariants](docs/SECURITY.md)
- [Reliability expectations](docs/RELIABILITY.md)
- [Execution-plan process](docs/exec-plans/README.md)
