# Plan: S3-backed ObjectStorage driver (staging)

**Status:** Active
**Owner:** Abhishek
**Started:** 2026-08-07
**Last updated:** 2026-08-07

## Outcome

Planner drawings can be stored in S3 instead of local disk, selected per
environment via `STORAGE_DRIVER`, so staging (and later production) is not
tied to a single instance's local filesystem.

## Context

Tracked as the "Storage" row in `docs/exec-plans/tech-debt-tracker.md`:
`LocalDiskStorage` (`src/infrastructure/storage/local-disk.storage.ts`) is
the only `ObjectStorage` implementation, so drawings are unreachable from any
other node and lost if the instance is replaced. AWS side for staging is
provisioned: bucket `grihabandhu-staging-storage` (ap-south-2), a
least-privilege IAM policy, and an IAM role (`grihabandhu-staging-ec2-role`)
attached to the EC2 instance — no static credentials involved.

## Acceptance Criteria

- [x] A second `ObjectStorage` implementation exists, backed by S3.
- [x] `storage.module.ts` selects the implementation from config
      (`storage.driver`), with `local` as the unchanged default.
- [x] Existing consumers (`ai-planner.service.ts`) require no changes.
- [x] `docker-compose.yml`'s `app.environment` forwards the new vars — not
      just `.env`.
- [ ] Staging server's `.env` has `STORAGE_DRIVER=s3` set and a real planner
      drawing has been generated and confirmed present in the bucket.

## Work

- [x] Add `@aws-sdk/client-s3` (runtime) and `@smithy/types` (dev).
- [x] Add `STORAGE_DRIVER`/`STORAGE_S3_BUCKET`/`AWS_REGION` to
      `validation.schema.ts`, conditional on driver via `Joi.when()`.
- [x] Extend `StorageConfig` in `app.config.ts`.
- [x] Add `src/infrastructure/storage/s3.storage.ts`.
- [x] Switch `storage.module.ts` to a `useFactory` provider.
- [x] Add `s3.storage.spec.ts` (mocked SDK, no network).
- [x] Update `.env.example` and `docker-compose.yml`.
- [x] Update `ARCHITECTURE.md` and close the tech-debt row.
- [ ] Manual staging cutover (server `.env` + `pm2 restart` + real upload
      check) — done outside this repo, by a human, when ready.

## Progress Log

- 2026-08-07: Implemented driver switch, S3 driver, tests, and doc updates.
  Staging cutover (setting the env vars on the actual server) intentionally
  left as a manual step, not automated here.

## Decisions

- **Decision:** Extend the existing `storage` config namespace rather than
  adding a new one.
  - **Why:** It's already storage-scoped and already registered in
    `config.module.ts`'s `load` array; a second namespace would be pure
    overhead.
  - **Consequences:** `StorageConfig` now carries both local and S3 fields
    together; harmless since only one set is ever read at a time based on
    `driver`.
- **Decision:** No key-traversal validation in `S3Storage`, unlike
  `LocalDiskStorage.resolveKey`.
  - **Why:** S3 keys aren't filesystem paths — `..` is a literal character,
    not a traversal vector.
  - **Consequences:** None; the local driver's validation stays as
    defense-in-depth for its own filesystem risk, not duplicated here.
- **Decision:** `S3Storage.onModuleInit()`'s `HeadBucketCommand` check is
  explicitly documented as a reachability signal only, not a substitute for
  verifying the IAM policy's actual permissions.
  - **Why:** `HeadBucket` only proves the bucket is reachable, not that
    `Put`/`Get`/`Delete` work — a real check requires exercising `put()`.
  - **Consequences:** The acceptance criteria's real verification step is a
    live upload through the app, not a passing boot log.

## Verification

| Command or check                                     | Result                      |
| ---------------------------------------------------- | --------------------------- |
| `pnpm test -- s3.storage.spec.ts`                    | Passed (5/5)                |
| `pnpm verify`                                        | Pending                     |
| Staging: generate a drawing with `STORAGE_DRIVER=s3` | Pending — manual, on server |

## Handoff

Code and tests are done; `pnpm verify` still needs a full run. Once green,
the remaining step is entirely manual and outside this repo: set
`STORAGE_DRIVER=s3`, `STORAGE_S3_BUCKET=grihabandhu-staging-storage`,
`AWS_REGION=ap-south-2` in the staging server's `.env`, `pm2 restart
grihabandhu`, generate a planner drawing through the app, and confirm the
object appears in the bucket (S3 console → Objects). Move this file to
`completed/` once that check passes.
