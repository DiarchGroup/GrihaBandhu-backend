# Plan: Persist AI planner drawings and make plans reloadable

**Status:** Active
**Owner:** Unassigned
**Started:** 2026-08-05
**Last updated:** 2026-08-05

## Outcome

A generated home plan and its drawings survive a page reload. `POST generate`
returns small JSON with drawing URLs instead of megabytes of inline base64, the
bytes are stored server-side, and new read endpoints let a client list a
project's planner sessions and reopen one with its plan, drawings, and
transcript.

## Context

- Feature code: `src/modules/ai-planner/`, `src/infrastructure/ai/`.
- New storage layer: `src/infrastructure/storage/`.
- Before this change, `AiPlannerService.generate` stripped `floorPlans` before
  persisting and returned the pixels inline, so drawings existed only in the HTTP
  response body. There were no `GET` routes at all.
- Consumer: the Next.js frontend, which proxies these routes and forwards the
  `wos_session` cookie.

Constraints:

- The planner routes require an authenticated user only, with no permission
  decorator (see the comment in `ai-planner.controller.ts`). The read routes
  match that, because gating only the image route would let a user generate a
  plan they cannot then view.
- The shared database means a migration must not fail on pre-existing rows.
- Deployment is pm2 on a single EC2 instance with a persistent disk.

## Acceptance Criteria

- [x] `POST generate` responses contain no `imageBase64` and are kilobytes, not
      megabytes.
- [x] Drawing bytes are reachable only through an authenticated, project-scoped
      route; an unknown id, another project's image, and a foreign project all
      answer `404`.
- [x] `GET sessions` and `GET sessions/:sessionId` return a project's sessions
      and one session's plan, drawing URLs, and transcript.
- [x] `POST generate` accepts an existing chat `sessionId` and attaches the plan
      to that thread, replacing any plan already on it.
- [x] `POST chat` refuses a `sessionId` belonging to another project.
- [x] A write failure mid-generation leaves no database row pointing at a
      missing file.
- [x] Sessions created before this change load with an empty drawing list rather
      than broken entries.
- [ ] The migration is applied to the shared database.

## Work

- [x] `ObjectStorage` interface, local-disk implementation, `@Global()` module.
- [x] `storage.localRoot` config, `STORAGE_LOCAL_ROOT` in Joi and
      `.env.example`, `/var` gitignored, Dockerfile chown plus a compose volume.
- [x] `planner_images` table, back-relation, `planner_messages` session index.
- [x] `planner-response.types.ts` and the pure `planner-plan.mapper.ts`.
- [x] `sessionId` on `PlannerPreferencesDto`; new `ListPlannerSessionsDto`.
- [x] Service: `writeDrawings`, `persistSession`, `assertSessionInProject`,
      `listSessions`, `getSession`, `openImage`, audit record.
- [x] Controller: three `GET` routes, `StreamableFile`, cache headers.
- [x] Unit tests for the storage layer, the mapper, and the service guards.
- [ ] Run the `planner_messages` orphan check and add the missing foreign key if
      it returns 0.
- [ ] Apply the migration with `pnpm prisma migrate deploy`.
- [ ] Live verification against a running server (see Verification).

## Progress Log

- 2026-08-05: Storage layer, migration, contract, service, controller and tests
  landed; `pnpm verify` passes. The migration has not been applied and the live
  checks have not run, because no database is reachable from the dev machine
  (`DATABASE_URL` points at `localhost:5432` and Docker is not running).

## Decisions

- **Decision:** Remove `imageBase64` from the HTTP response rather than return it
  alongside a URL.
  - **Why:** Keeping both preserves the multi-megabyte payload the change exists
    to eliminate, and doubles the code paths with no consumer for the base64 one.
  - **Consequences:** Any consumer reading `floorPlans[].imageBase64` must switch
    to `floorPlans[].url`. The frontend is the only consumer and changes with it.

- **Decision:** Convert base64 to bytes in `AiPlannerService`, not in the AI
  provider.
  - **Why:** `ai-provider.interface.ts`, both providers and `floor-plan.spec.ts`
    stay untouched, so the reasoning layer is provably undisturbed.
  - **Consequences:** All drawings are still held in memory as base64 during a
    generate call (~25 MB worst case). Handing the provider a storage sink so
    each drawing streams out as produced is the follow-up if that hurts.

- **Decision:** Write every file before opening the transaction, and delete
  superseded files only after it commits.
  - **Why:** The only reachable inconsistency becomes files-without-rows, which
    is invisible and reclaimable, instead of rows-without-files, which is a
    broken image in the UI.
  - **Consequences:** A failed generate wastes the image spend. Retry with
    partial persistence needs the async job design, which is out of scope.

- **Decision:** No `project_id` column on `planner_images`.
  - **Why:** Authorization walks `imageId → planner_sessions.project_id →
ProjectAccessResolver`, reusing the existing helper.
  - **Consequences:** One extra indexed lookup per image read, and no
    denormalized column that can drift out of sync.

- **Decision:** Ship only the `planner_messages` session index, not the missing
  foreign key.
  - **Why:** `ADD CONSTRAINT` fails on any pre-existing orphan row in the shared
    database, and deleting production rows inside a migration is not acceptable.
  - **Consequences:** Tracked in the tech debt tracker with the exact query that
    unblocks it. The write paths now validate session ownership, so no new
    orphans can be created.

- **Decision:** Regenerating replaces a session's plan in place.
  - **Why:** One session is one thread with one current plan, which is what
    reloading a session means to a client.
  - **Consequences:** No plan history. Two plans side by side means omitting
    `sessionId` to start a second session.

- **Decision:** No `@SkipSessionRotation` mechanism, which an earlier draft of
  this plan called for.
  - **Why:** `res.cookie('wos_session', …)` appears only in
    `auth-callback.controller.ts`; `AuthGuard` does not re-seal the session and
    there are no interceptors. There is no rotation on normal routes to skip.
  - **Consequences:** Parallel image requests are not at risk from cookie
    rotation. The frontend's rotation-carrying helpers are harmless but describe
    behaviour this backend does not have.

## Verification

| Command or check                                                           | Result                           |
| -------------------------------------------------------------------------- | -------------------------------- |
| `pnpm verify`                                                              | Pass (46 tests)                  |
| `pnpm test -- src/infrastructure/ai/floor-plan.spec.ts` unchanged          | Pass                             |
| `POST generate` response contains no `imageBase64`                         | Pending — needs a running server |
| `GET images/:imageId` returns a PNG with the stored `Content-Length`       | Pending — needs a running server |
| `GET images/:imageId` for another project's image returns `404`            | Pending — needs a running server |
| `GET sessions/:sessionId` after a reload returns the same drawing URLs     | Pending — needs a running server |
| `POST chat` with a foreign `sessionId` returns `404`                       | Pending — needs a running server |
| Stub provider (blank `OPENAI_API_KEY`) returns `201` with `floorPlans: []` | Pending — needs a running server |
| Docker: generate, `docker compose restart app`, re-fetch the image         | Pending — Docker not running     |
| `pnpm prisma migrate deploy`                                               | Pending — no database reachable  |

## Handoff

Code is complete and the non-mutating gate passes. Three things need an
environment this machine does not have:

1. Run the orphan query in the tech debt tracker; if it returns 0, add the
   `planner_messages` → `planner_sessions` relation in its own migration.
2. `pnpm prisma migrate deploy` to apply `add_planner_images`. The migration is
   purely additive (one table, two indexes, one foreign key) and takes no locks
   on existing planner rows.
3. Work the pending rows in the Verification table against a running server.

Operationally, set `STORAGE_LOCAL_ROOT` to an absolute path outside
`/home/ubuntu/GrihaBandhu-backend` before deploying, because the CD workflow runs
`git pull` inside that checkout.
