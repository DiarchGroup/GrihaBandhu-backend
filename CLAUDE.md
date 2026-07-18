# CLAUDE.md — Grihabandhu Backend

NestJS 11 + Prisma 7 (Postgres via `@prisma/adapter-pg`) + WorkOS JWT auth (jose). All routes prefixed `/v1`. Swagger at `/api/docs`.

## Commands

```bash
pnpm start:dev          # dev server (watch)
pnpm build              # nest build
pnpm lint               # eslint --fix
pnpm test               # unit tests (*.spec.ts under src/)
pnpm test:e2e           # e2e tests (test/)
pnpm prisma:migrate     # migrate dev + generate
pnpm prisma:generate    # regenerate client (output: src/generated/prisma)
```

## Layout

```
src/
  main.ts               # bootstrap: global prefix, ValidationPipe, ApiExceptionFilter, CORS, Swagger
  app.module.ts         # root module — register every feature module here
  config/               # @nestjs/config namespaced configs + Joi validation schema
  infrastructure/prisma # global PrismaModule/PrismaService — never instantiate PrismaClient elsewhere
  generated/prisma      # prisma generated client — never edit
  common/
    decorators/         # @CurrentUser(), @Roles()
    guards/             # RolesGuard (AuthGuard lives in modules/auth)
    filters/            # ApiExceptionFilter (global)
    interfaces/         # AuthenticatedUser
  modules/<feature>/    # one directory per feature module
```

## Creating a new module (follow this exactly)

Structure — flat, one folder per feature:

```
src/modules/<feature>/
  <feature>.module.ts
  <feature>.controller.ts
  <feature>.service.ts
  <feature>.service.spec.ts
  dto/                  # only if the module accepts request bodies/queries
```

Rules:

1. **Module**: declare `controllers` + `providers`; `exports` only what other modules inject. Register in `app.module.ts`.
2. **Controller**: thin — no business logic, no Prisma. Decorate with `@ApiTags('<feature>')`, `@ApiBearerAuth()`, and per-route `@ApiOperation` + response decorators (see `projects.controller.ts` as reference).
3. **Service**: all business logic and DB access. Inject `PrismaService` directly (PrismaModule is `@Global()` — no import needed).
4. **Auth**: routes are protected by the global auth setup (`AuthGuard`); get the caller with `@CurrentUser() user: AuthenticatedUser`. Derive the tenant with `requireOrganizationId(currentUser)` (`src/common/utils/require-organization-id.ts`) — never trust an org/owner id from the body. Permission-gate routes with `@RequireProjectPermission('<perm>')` (project-scoped, e.g. `boq:view`) or `@RequireOrgPermission('<perm>')` (org-scoped) — enforced by the global `ProjectRbacGuard` / `OrganizationRbacGuard`. Unauthenticated routes (lead capture, webhooks, health): `@Public()`. (`@Roles`/`RolesGuard` exist but are currently unused — prefer the permission decorators.)
5. **DTOs**: class-based with `class-validator` decorators. Global ValidationPipe runs `whitelist + forbidNonWhitelisted + transform` — every accepted field must have a decorator or requests 400.
6. **Errors**: throw Nest HTTP exceptions (`NotFoundException`, `ForbiddenException`, …) from services; `ApiExceptionFilter` shapes the response. No try/catch that swallows errors, no custom error envelopes.
7. **Config**: new env vars go in `.env.example`, `src/config/validation.schema.ts` (Joi), and a namespaced config in `src/config/`. Read via `configService.getOrThrow('<ns>.<key>')` — never `process.env` outside config.
8. **Tests**: one `*.spec.ts` per service using `@nestjs/testing` with mocked `PrismaService`. Controllers with logic-free pass-through methods don't need specs.

## Conventions

- Prisma schema changes: edit `prisma/schema.prisma`, run `pnpm prisma:migrate` — never hand-write SQL migrations or edit generated client.
- No repositories/interfaces/abstract layers over Prisma — service calls Prisma directly.
- Multi-step writes that must be atomic: `prisma.$transaction`.
- Everything organization-scoped: filter **every** read and write by the caller's `organization_id` — a cross-org id then simply won't match (throw `NotFoundException` on a miss). This is the security boundary, not a nicety. Never trust ids from the request body for ownership.
- Audit state-changing actions (create/update/delete): inject `AuditLogService` (`src/infrastructure/audit/audit-log.service.ts`) and call `.record({ actorUserId, organizationId, action, resourceType, resourceId, beforeJson?, afterJson? })`. For update/delete, fetch the `before` row first for the before-image.
- Reference module: `src/modules/projects/*` is the canonical pattern (tenant scoping + permission gating + audit). Only `AuthService.register` is currently a stub.
- Imports: relative paths (no path aliases configured).
- Formatting/lint: `pnpm format` + `pnpm lint` before commit; Prettier settings are authoritative.
