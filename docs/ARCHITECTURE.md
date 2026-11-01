# Grihabandhu Backend — Architecture & Contribution Guide

This document explains how the codebase is structured, the principles behind that structure, how to contribute, and the mistakes to avoid. Read it fully before writing your first feature.

---

## 1. Tech Stack

| Concern         | Choice                                      | Notes                                                                      |
| --------------- | ------------------------------------------- | -------------------------------------------------------------------------- |
| Runtime         | Node.js (v24)                               |                                                                            |
| Framework       | NestJS 11 (Express adapter)                 |                                                                            |
| Language        | TypeScript 5                                | Strict typing expected                                                     |
| Database        | PostgreSQL                                  |                                                                            |
| ORM             | Prisma **7**                                | `@prisma/adapter-pg` driver adapter; CLI configured via `prisma.config.ts` |
| Config          | `@nestjs/config` + Joi                      | Env validated at boot                                                      |
| API Docs        | `@nestjs/swagger` (OpenAPI)                 | Served at `/api/docs`                                                      |
| HTTP logging    | Structured privacy-safe request diagnostics |                                                                            |
| Package manager | pnpm                                        | Do not use npm/yarn                                                        |
| Lint / Format   | ESLint + Prettier                           |                                                                            |
| Tests           | Jest + Supertest                            |                                                                            |

---

## 2. Directory Layout

```
.
├── prisma.config.ts               # Prisma CLI config: schema path, datasource URL, seed command
├── prisma/                        # Database layer (outside src, not compiled into dist)
│   ├── schema.prisma              # Single source of truth for the data model
│   ├── migrations/                # Generated migration history — never edit by hand
│   └── seed.ts                    # Idempotent seed script (uses upsert)
│
├── src/
│   ├── main.ts                    # Bootstrap only: logger, morgan, Swagger, listen
│   ├── app.module.ts              # Root module: composes feature modules, nothing else
│   ├── generated/prisma/          # Generated Prisma client — gitignored, run `pnpm prisma:generate`
│   │
│   ├── config/                    # Everything about configuration lives here
│   │   ├── config.module.ts       # Dedicated ConfigModule wrapping @nestjs/config
│   │   ├── app.config.ts          # Typed config namespaces (app, database) via registerAs
│   │   └── validation.schema.ts   # Joi schema — every env var must be declared here
│   │
│   ├── common/                    # Cross-cutting, framework-level code (no business logic)
│   │   ├── decorators/            # @Roles()
│   │   ├── enums/                 # Role enum
│   │   ├── guards/                # RolesGuard (RBAC / authorization)
│   │   └── interfaces/            # AuthenticatedUser (shared shape of request.user)
│   │
│   ├── infrastructure/            # Technical integrations (DB, queues, mail, ...)
│   │   ├── prisma/
│   │   │   ├── prisma.module.ts   # @Global() — registered once in AppModule
│   │   │   └── prisma.service.ts  # extends PrismaClient; connects/disconnects with lifecycle
│   │   └── storage/               # Binary artifact store (planner drawings)
│   │       ├── object-storage.interface.ts # ObjectStorage + OBJECT_STORAGE token
│   │       ├── local-disk.storage.ts       # local filesystem under STORAGE_LOCAL_ROOT
│   │       ├── s3.storage.ts               # S3, via storage.s3Bucket/awsRegion
│   │       └── storage.module.ts           # @Global() — picks local vs s3 via storage.driver
│   │
│   └── modules/                   # Feature modules — the business logic of the app
│       ├── health/                # GET /health (no service; static response)
│       ├── auth/                  # WorkOS AuthKit login, callback, session, logout
│       │   ├── guards/            # AuthGuard ("who are you?")
│       │   ├── decorators/        # @Public() (opt out of authentication)
│       │   └── dto/               # Auth request DTOs (direct register is a stub)
│       └── users/                 # Full CRUD example — use as the template
│           ├── users.module.ts
│           ├── users.controller.ts
│           ├── users.service.ts
│           └── dto/
│
├── .env                           # Local values — NEVER committed (gitignored)
├── .env.example                   # Committed template — keep in sync with .env keys
└── docs/                          # You are here
```

### Layer responsibilities

**`main.ts`** — application bootstrap only. Logger setup, request correlation, Swagger document, port binding. No business logic, no feature wiring.

**`app.module.ts`** — a composition root. It imports `ConfigModule`, `PrismaModule`, and feature modules. It must stay this small:

```ts
@Module({
  imports: [ConfigModule, PrismaModule, HealthModule, AuthModule, UsersModule],
})
export class AppModule {}
```

**Controllers** — HTTP translation only. They accept a DTO, delegate to a service, and return the result. A controller method body should almost always be one line. Every route gets `@ApiTags` and `@ApiOperation` for Swagger.

**Services** — all business logic and all data access. We deliberately do **not** use a repository layer; services call `PrismaService` directly. Services throw Nest HTTP exceptions (`NotFoundException`, `ConflictException`, ...) — controllers never construct error responses themselves.

**DTOs** — the shape of data crossing the HTTP boundary, decorated with `@ApiProperty` for Swagger. Update DTOs derive from create DTOs via `PartialType(CreateXDto)` (imported from `@nestjs/swagger`, so derived docs stay correct).

**`common/`** — guards, decorators, enums, interfaces, and (later) pipes, filters, interceptors. Anything here must be usable by _any_ module and contain zero business logic. **`common/` must never import from `modules/`** — dependencies point inward only. That is why the `AuthenticatedUser` interface lives here (both `AuthGuard` and `RolesGuard` need it) even though `AuthGuard` itself lives in the auth module.

**`infrastructure/`** — wrappers around external systems. Prisma and S3 today (`storage/` picks between `local-disk.storage.ts` and `s3.storage.ts` via `storage.driver`); Redis, mail, etc. belong here later, each as its own module.

---

## 3. Request Lifecycle

Every request flows through this pipeline; know it when debugging:

```
HTTP request
  → request diagnostics (server correlation ID; fixed route/status/duration)
  → routing
  → Global guards (AuthGuard, organization RBAC, project RBAC)
  → DTO binding (@Body/@Param)
  → Controller (delegates)
  → Service (business rules + Prisma queries)
  → PostgreSQL
  ← JSON response / HttpException → JSON error
```

### Authentication vs authorization — ownership split

```
Request
  ↓
AuthGuard (modules/auth)          "Who are you?" (WorkOS sealed session)
  ↓  attaches request.user = { id, email, roles }
Organization/Project guards       "Are you allowed?"
  ↓
Controller
```

- **The auth module owns authentication**: WorkOS AuthKit login, callback, sealed-session verification, logout, and user identity — `AuthGuard` and the `@Public()` decorator live in `modules/auth/`.
- **`common/` owns authorization**: role checking, permission checking, generic access control — `RolesGuard`, `@Roles()`, and the `Role` enum live in `common/`.
- `AuthGuard` answers _who are you_ — it authenticates the sealed WorkOS session and attaches `request.user` (`AuthenticatedUser`).
- The organization and project RBAC guards answer _are you allowed_ from permission metadata and the caller's organization/project roles. `RolesGuard` remains available for coarse platform roles. 401 = not authenticated; 403 = authenticated but not permitted.
- `@Public()` marks a route as exempt from `AuthGuard`.
- Guard order matters: authorization guards depend on the user that `AuthGuard`
  attaches.

---

## 4. Configuration System

Inside production `src/`, only `src/config/app.config.ts` reads environment values. Prisma tooling and explicitly isolated CLI/test fixtures are documented exceptions; fixture tools never load application .env or accept shared/remote databases.

Flow:

1. `.env` is loaded by the dedicated `ConfigModule` (`src/config/config.module.ts`), which wraps `NestConfigModule.forRoot` with `isGlobal: true`.
2. `validation.schema.ts` (Joi) validates every variable **at boot**. Invalid or missing required values crash the app immediately with a full list of problems (`abortEarly: false`). This is intentional — fail fast, never run half-configured.
3. `app.config.ts` maps raw env vars into typed, namespaced objects via `registerAs('app', ...)` and `registerAs('database', ...)`.
4. Consumers inject `ConfigService` and read namespaced keys:

```ts
constructor(private readonly config: ConfigService) {}
// ...
const port = this.config.get<number>('app.port');
const db = this.config.get<DatabaseConfig>('database');
```

**Adding a new env var — always three steps, plus the template:**

1. Add it to the Joi schema in `validation.schema.ts` (required, or with a default).
2. Map it into a namespace in `app.config.ts` (extend the interface too).
3. Add it to your local `.env`.
4. Mirror the key in `.env.example` (placeholder value, never a real secret).

---

## 5. Database & Prisma Workflow

`prisma/schema.prisma` is the single source of truth for the data model. Models use `@@map` to keep table names snake_case/plural (`users`) while classes stay PascalCase.

Day-to-day commands:

| Command                             | What it does                                         |
| ----------------------------------- | ---------------------------------------------------- |
| `pnpm prisma:generate`              | Regenerates the typed client after any schema change |
| `pnpm prisma:migrate --name <desc>` | Creates + applies a migration in dev                 |
| `pnpm prisma:seed`                  | Runs `prisma/seed.ts`                                |
| `pnpm prisma:studio`                | GUI to browse the database                           |

Rules:

- **Schema change → migration → generate.** Never mutate the database manually; if the schema and migrations disagree, migrations win.
- Migration files under `prisma/migrations/` are append-only history. Never edit or delete an existing migration that has been pushed/shared.
- Seeds must be idempotent — use `upsert`, never bare `create`.
- `PrismaService` connects on module init and disconnects on shutdown. The app **fails fast** if the DB is unreachable at boot; that is by design.
- The generated client lives inside `node_modules`, so it disappears whenever `node_modules` is rebuilt. The project's own `postinstall` script (`prisma generate` in `package.json`) regenerates it on every install — don't remove that script. If you ever still see `'@prisma/client' has no exported member 'PrismaClient'`, run `pnpm prisma:generate`.

---

## 6. API Documentation (Swagger)

- UI: `http://localhost:3000/api/docs` — raw spec at `/api/docs-json`.
- The `@nestjs/swagger` CLI plugin is enabled in `nest-cli.json`, so DTO properties are inferred from TypeScript types automatically; add `@ApiProperty({ example: ... })` for examples and extra detail.
- Every controller: `@ApiTags('<feature>')`. Every route: `@ApiOperation({ summary: ... })`.
- Bearer auth is pre-configured in the document builder (`.addBearerAuth()`); protected endpoints should add `@ApiBearerAuth()` once real auth lands.
- **A route that is not documented is not done.** Check the Swagger UI before opening a PR.

---

## 7. How to Contribute

### Setting up

```bash
pnpm install
cp .env.example .env            # ask a teammate for real DATABASE_URL/WORKOS_* values
docker run --name grihabandhu-pg -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=grihabandhu -p 5432:5432 -d postgres:16
pnpm prisma:migrate --name init
pnpm prisma:seed
pnpm start:dev
```

> ⚠️ `DATABASE_URL` currently points at the shared RDS database (same one beta uses), not a local Postgres — the `docker run` line above is only needed if you're using a local database instead. Migrate/seed affect whatever `DATABASE_URL` points at; coordinate with the team before running them against the shared one.

### Adding a new feature module (the template)

Copy the shape of `src/modules/users/`:

1. Create `src/modules/<feature>/` with `<feature>.module.ts`, `<feature>.controller.ts`, `<feature>.service.ts`, and `dto/`.
2. If the feature owns data, add the model to `schema.prisma`, run `pnpm prisma:migrate --name add_<feature>`, then `pnpm prisma:generate`.
3. Service injects `PrismaService` directly (it's global — no module import needed for DI, but `PrismaModule` itself stays registered in `AppModule`).
4. Controller: thin, Swagger-decorated, delegates everything.
5. Register the module in `app.module.ts`.
6. Export the service from the module **only if** another module genuinely needs it.

### Workflow

1. Branch from `main`: `feat/<short-name>`, `fix/<short-name>`, `chore/<short-name>`.
2. Keep commits small and message them conventionally: `feat(users): add pagination`, `fix(auth): reject empty bearer token`.
3. Before pushing, all of these must pass locally:
   ```bash
   pnpm verify
   ```
4. Open a PR against `main`. Describe _what_ and _why_; screenshots of Swagger for new endpoints are appreciated.
5. PRs that change the data model must include the migration files.
6. PRs that add env vars must touch all four places (schema, config, `.env`, `.env.example`) — reviewers should reject otherwise.

---

## 8. Principles & Things to Remember

- **Thin controllers, fat services.** If a controller method has an `if` statement about business state, the logic is in the wrong layer.
- **DTOs at the edges, Prisma types inside.** HTTP payloads are DTO classes; internal returns use Prisma-generated types (`User`).
- **Fail fast.** Bad env config or an unreachable DB should kill the boot, not surface as runtime 500s an hour later.
- **Secure by default (target state).** Once real auth lands, guards go global via `APP_GUARD` and public routes opt out with `@Public()` — not the reverse.
- **One feature = one module.** Cross-module access happens only through exported services, never by importing another module's internals directly.
- **`@Global()` doesn't mean "no import needed anywhere".** A global module (like `PrismaModule`) still must be registered once, in `AppModule`. Removing it from there breaks all DI that depends on `PrismaService`.
- **Keep `.env.example` truthful.** It is the onboarding contract for the next developer.
- **pnpm build-script approvals**: this repo uses pnpm's `allowBuilds` (in `pnpm-workspace.yaml`). If a newly added dependency needs a postinstall script, approve it deliberately there — never blanket-approve.
- **`prisma/` is excluded from the production build** (`tsconfig.build.json`). If you add other top-level TS folders (e.g. `scripts/`), exclude them too or `dist/` layout will break.
- Use the `Role` enum for any role comparison — never raw strings.
- HTTP status semantics: `401` = unauthenticated, `403` = unauthorized, `404` = not found, `409` = conflict (e.g. duplicate email). Throw the matching Nest exception from services.

---

## 9. Things NOT To Do

- ❌ **Do not read `process.env` anywhere except `src/config/app.config.ts`.** Inject `ConfigService` instead. (The only exceptions: `prisma.config.ts` and `prisma/seed.ts`, which run outside Nest.)
- ❌ **Do not call `PrismaService` from controllers.** Data access belongs in services.
- ❌ **Do not add a repository layer.** We evaluated it and removed it — services use Prisma directly. Don't reintroduce it piecemeal.
- ❌ **Do not import `@prisma/client` directly.** The client is generated to `src/generated/prisma` — import `PrismaClient` and model types from `../../generated/prisma/client` (adjust the relative path). Do not commit or hand-edit anything under `src/generated/`.
- ❌ **Do not put the datasource `url` back in `schema.prisma`.** In Prisma 7 the database URL lives in `prisma.config.ts` (CLI) and the `PrismaPg` adapter in `prisma.service.ts` (runtime).
- ❌ **Do not move `@prisma/client` to `devDependencies`.** It is a runtime dependency; production installs would crash. (The `prisma` CLI _is_ a devDependency — that's correct.)
- ❌ **Do not commit `.env`** or any file containing real credentials. If a secret leaks into git history, rotate it — deleting the commit is not enough.
- ❌ **Do not edit or delete existing migration files.** Create a new migration to change the schema.
- ❌ **Do not put business logic in guards, decorators, or anything under `common/`.**
- ❌ **Do not import anything from `modules/` inside `common/`.** Dependencies flow `modules → common`, never the reverse. Shared types (like `AuthenticatedUser`) belong in `common/interfaces/`.
- ❌ **Do not put authentication logic in `common/`.** Identity, tokens, and `AuthGuard` belong to `modules/auth`; `common/` only handles generic access control (RBAC).
- ❌ **Do not skip Joi validation for a new env var** "because it's optional". Declare it with `.optional()` or a default — undeclared variables are invisible contract.
- ❌ **Do not bypass DTOs** by typing request bodies as `any` or reading `req.body` directly.
- ❌ **Do not construct error responses manually** (`res.status(...)`) — throw Nest `HttpException` subclasses and let the framework format them.
- ❌ **Do not import `ConfigModule` from `@nestjs/config` in feature code.** Use the dedicated `src/config/config.module.ts`; `ConfigService` is already global.
- ❌ **Do not use npm or yarn.** The lockfile is pnpm's; mixing package managers corrupts installs.
- ❌ **Do not merge with failing `pnpm lint`, `pnpm build`, or `pnpm test`.**

---

## 10. Current Status / Known Gaps

- WorkOS AuthKit login, callback, sealed-session authentication, logout, and
  webhook synchronization are implemented. The direct `register` endpoint still
  returns `501`; account creation should use AuthKit until that endpoint is
  removed or implemented.
- Authentication, organization RBAC, project RBAC, validation, and exception
  shaping are registered globally in `AppModule`.
- Fine-grained roles and permissions are persisted in Prisma. The code-level
  `Role` enum remains for coarse role comparisons.
- CI runs the repository's non-mutating `pnpm verify` gate. Coverage of business
  services and authenticated/tenant-isolation e2e journeys remains limited; see
  [the quality scorecard](QUALITY_SCORE.md) and
  [technical debt tracker](exec-plans/tech-debt-tracker.md).

When you pick up one of these, update this document in the same PR.

## Internal workflow additions (2026-10-31)

The composition root now includes project-workflows, contractors, service-packages and operations modules. Their [product contracts](product-specs/remaining-workflows.md) distinguish actual manual records from external activation. Private account export streams bounded pages. Diagnostic helpers live in infrastructure/diagnostics; storage wrappers report fixed failure signals without file keys. [Workflow acceptance](testing/workflow-acceptance.md) includes disposable PostgreSQL and provider-free browser paths.
