# Production deployment

Pushes to `main` and manual main-branch runs invoke `.github/workflows/cd.yml`.
The deployment first runs the reusable Quality workflow on that exact commit.
Releases are serialized in Actions and with an operating-system `flock` on EC2;
active migrations are never cancelled by a newer push. A superseded commit fails
before updating the server checkout. Manual runs from other branches cannot deploy.

The SSH target remains `/home/ubuntu/GrihaBandhu-backend`, using the existing
`EC2_HOST`, `EC2_USERNAME` and `EC2_SSH_KEY` secrets. Host-key setup retains the
existing trust-on-first-use policy. The streamed release script requires a clean
`main` checkout and fast-forwards to the exact triggering commit, never a later
unverified commit. Existing server configuration stays outside Git.

## Release gates

1. Verify migration history against checked-in SQL checksums. Failed migrations,
   unknown applied migrations or changed checksums block deployment.
2. Create a private directory under `/home/ubuntu/grihabandhu-backups/`, containing
   the previous source commit archive, compiled `dist`, previous commit ID and a
   fresh full PostgreSQL custom-format dump. The dump uses the configured database
   over TLS without putting credentials in command arguments or Actions logs.
3. Require a nonempty dump, `pg_restore --list` with table data, and a full
   archive decode through `pg_restore --file=/dev/null` (no database writes).
4. Install locked dependencies and generate Prisma, then build the application.
5. Run `pnpm exec prisma migrate deploy` and `pnpm exec prisma migrate status`.
   Neither development migration commands, seeds nor schema pushes run here.
6. Restart `grihabandhu` through PM2. Require HTTP success and `status: ok` from
   `/api/v1/health`, with bounded retries, then check the same route through the
   public frontend proxy. Any failure makes the Actions job fail.

Prerequisites: existing Node/pnpm/PM2, `flock`, `curl`, `tar`, and compatible
`pg_dump`/`pg_restore` binaries on EC2. Missing tools, database authentication,
backup storage capacity or catalog verification fail before migration/restart.
Raw subprocess errors are suppressed because they can contain connection secrets.
Actions reports the failed phase and the private backup directory when completed.

## Failure and recovery

A backup failure leaves the existing compiled service running. Build or migration
failure prevents restart. A migration may partially apply before Prisma fails;
inspect migration history and fix forward through a reviewed migration. Never
reset, seed, automatically undo SQL, or restore a backup over a live database.

A failed health check after restart fails the workflow but does not automatically
roll back code or data. Inspect the failed phase on EC2. For application recovery,
use `commit-before`, `source-before.tar.gz` and `backend-before.tar.gz` in the logged
backup directory to prepare the previous application in a separate directory,
install its locked dependencies, verify schema compatibility, then deliberately
switch PM2 and repeat local/public health checks. Preserve the failed release for
inspection. Destructive schema changes require an expand/contract rollout because
the previous process serves requests until restart.

For data recovery, an authorized operator restores `database-before.dump` into a
**separate PostgreSQL database**, validates data and permissions, and plans an
explicit connection cutover. RDS point-in-time recovery is another operator path;
retain its configured automated backups. Archive readability is a backup check,
not a full restore drill or proof of RDS retention. Dumps remain private on EC2,
are never uploaded as Actions artifacts and are not automatically deleted. Monitor
disk use and move/expire backups through the organization's retention procedure.

Frontend releases are independent: coordinate backend-first for schema-dependent
features. Its staged build checks backend health before promotion, but health
alone cannot prove a feature's required migration has shipped.
