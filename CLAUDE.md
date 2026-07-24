# Claude Guide — Grihabandhu Backend

Read [AGENTS.md](AGENTS.md) first. It is the canonical agent map. Follow its
linked sources of truth rather than expanding this file into a second manual.

## Runtime Facts

- NestJS 11, Prisma 7, PostgreSQL, and WorkOS AuthKit sealed-session auth.
- Normal routes use `/api/v1`; `/callback` and `/api/docs` are exceptions.
- Global request controls live in `src/app.module.ts`: authentication,
  organization/project RBAC, DTO validation, and exception shaping.
- Generated Prisma code lives under `src/generated/prisma/` and is never edited.

## Commands

```bash
pnpm start:dev          # local server with watch mode
pnpm test               # unit tests
pnpm test:e2e           # database-backed e2e suite
pnpm check:harness      # docs and architecture invariants
pnpm verify             # non-mutating CI-equivalent gate
pnpm prisma:generate    # regenerate the Prisma client
pnpm prisma:migrate     # create/apply a development migration
```

Use pnpm only. Run focused tests while iterating and `pnpm verify` before
handoff.

## Implementation Reminders

- Copy established module shape from `src/modules/projects/`.
- Controllers translate HTTP and delegate; services own decisions and Prisma.
- Use class DTOs with `class-validator`; unknown request fields are rejected.
- Derive organization identity from `AuthenticatedUser`, never request bodies.
- Apply project or organization permission decorators to protected operations.
- Use `@Public()` only for intentionally unauthenticated endpoints.
- Record state changes through `AuditLogService`.
- Use `prisma.$transaction` for multi-step writes that must be atomic.
- Add environment variables to Joi validation, namespaced config, and
  `.env.example`; feature code reads them through `ConfigService`.
- Never add a repository layer, hand-write an existing migration, edit generated
  Prisma code, or commit secrets.

For deeper rules, use:

- [Architecture](docs/ARCHITECTURE.md)
- [Security](docs/SECURITY.md)
- [Reliability](docs/RELIABILITY.md)
- [Active plans](docs/exec-plans/active/README.md)
- [Technical debt](docs/exec-plans/tech-debt-tracker.md)
