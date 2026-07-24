# Grihabandhu Backend

Backend API for **Grihabandhu**, built with [NestJS](https://nestjs.com) 11, [Prisma](https://www.prisma.io) 7, and PostgreSQL.

> 📖 **New to this repo? Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) first.** It covers the architecture, contribution workflow, coding principles, and the list of things you must not do.

## Tech Stack

- **NestJS 11** (Express adapter) + TypeScript
- **PostgreSQL** via **Prisma 7** (`@prisma/adapter-pg` driver adapter; client generated to `src/generated/prisma`, CLI configured in `prisma.config.ts`)
- **@nestjs/config** with Joi env validation (fail-fast at boot)
- **Swagger / OpenAPI** at `/api/docs`
- **morgan** HTTP access logs
- **pnpm** (only — no npm/yarn)

## Quick Start

```bash
# 1. Install dependencies (also generates the Prisma client)
pnpm install

# 2. Configure environment
cp .env.example .env      # then fill in real values

# 3. Start PostgreSQL (example via Docker — only needed if you're using a
#    local database; skip this if DATABASE_URL in your .env already points
#    at the shared RDS database instead)
docker run --name grihabandhu-pg \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=grihabandhu \
  -p 5432:5432 -d postgres:16

# 4. Apply migrations and seed
# NOTE: this runs against whatever DATABASE_URL currently points at. Right
# now that's usually the shared RDS database (same one beta uses) — check
# your .env before running this, and coordinate with the team first.
pnpm prisma:migrate --name init
pnpm prisma:seed

# 5. Run in watch mode
pnpm start:dev
```

The API is now at `http://localhost:3000/api/v1` and the Swagger UI at `http://localhost:3000/api/docs`.

> Every route is under the `/api/v1` prefix except `GET /callback` (the WorkOS AuthKit redirect target, which must match `WORKOS_REDIRECT_URI` exactly) and the Swagger UI itself.

## Project Structure (short version)

```
prisma.config.ts      # Prisma CLI config: schema path, datasource URL, seed command
prisma/               # schema.prisma, migrations/, seed.ts
src/
├── main.ts           # bootstrap: logger, morgan, Swagger, listen
├── app.module.ts     # composition root
├── config/           # ConfigModule, typed namespaces, Joi validation
├── common/           # authorization: RolesGuard, @Roles(), Role enum, shared interfaces
├── infrastructure/   # prisma module + service
└── modules/          # feature modules: health, users,
                      # auth (authentication: AuthGuard, @Public(), login/register)
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full layout, layer responsibilities, and the request lifecycle.

## Scripts

| Script                                          | Purpose                                            |
| ----------------------------------------------- | -------------------------------------------------- |
| `pnpm start:dev`                                | Run with hot reload                                |
| `pnpm build`                                    | Compile to `dist/`                                 |
| `pnpm start:prod`                               | Run compiled build                                 |
| `pnpm lint` / `pnpm format`                     | ESLint (with fix) / Prettier                       |
| `pnpm test` / `pnpm test:e2e` / `pnpm test:cov` | Jest tests                                         |
| `pnpm check:harness`                            | Validate documentation and architecture invariants |
| `pnpm verify`                                   | Run the same non-mutating quality gate used by CI  |
| `pnpm prisma:generate`                          | Regenerate Prisma client after schema changes      |
| `pnpm prisma:migrate --name <desc>`             | Create + apply a dev migration                     |
| `pnpm prisma:seed`                              | Seed the database (idempotent)                     |
| `pnpm prisma:studio`                            | Browse the DB in a GUI                             |

## Environment Variables

All variables are validated with Joi at boot — the app refuses to start with an invalid config. The authoritative list lives in [`src/config/validation.schema.ts`](src/config/validation.schema.ts); the template is [`.env.example`](.env.example).

Adding a variable requires touching **four** places: the Joi schema, `src/config/app.config.ts`, your `.env`, and `.env.example`. Details in [`docs/ARCHITECTURE.md` §4](docs/ARCHITECTURE.md#4-configuration-system).

## Contributing

- Branch from `main` (`feat/...`, `fix/...`, `chore/...`), keep PRs small.
- Before pushing: run `pnpm verify`.
- Schema changes must include their migration files; new env vars must update all four config touchpoints.
- Full workflow, principles, and the do-not-do list: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §7–§9.

## License

UNLICENSED — private project.
