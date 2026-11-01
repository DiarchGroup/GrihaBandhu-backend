# GrihaBandhu PostgreSQL preflight

Status: implemented; separate read-only diagnostic
Owner: Deployment engineering
Last verified: 2026-10-21

The fixed SSH target is `/home/ubuntu/GrihaBandhu-backend`, using the same `EC2_HOST`, `EC2_USERNAME` and `EC2_SSH_KEY` secret injection as deployment. The checked-in script is streamed from the reviewed Actions commit; it does not require pulling new code onto the server. It uses existing server `dotenv`/`pg` dependencies and configuration without importing application modules. Checkout status uses `git --no-optional-locks status --porcelain` to suppress optional index refresh/writes.

The first SQL statement is `BEGIN READ ONLY`. It reads database/role identity fingerprints, `_prisma_migrations` names/checksums/status (never migration error logs), and the four relevant tables' column catalogs. The reviewed runner checkout supplies migration names and exact SQL checksums, so an old server checkout cannot hide the two new pending migrations. Rollback/connection close run on error; no application data is selected. Connection/query timeouts are five seconds.

For a standard RDS instance endpoint only, existing remote AWS CLI/IAM may read that exact instance's retention/latest-restorable metadata. No account-wide listing, snapshot, restore or permission change is attempted. Missing CLI/IAM, nonstandard endpoints, failed requests or endpoint mismatches are unavailable. Backup metadata is not a verified restore. The configured `.env` database and currently running PM2 process are not proven identical; that remains an explicit blocker. This script never invokes PM2 (which could start a daemon).

## Manual diagnostic run

In this repository's GitHub **Actions**, choose **Read-only production preflight**, **Run workflow**, branch **main**, then **Run workflow**. Do not select the deployment/release workflow. The repository, main-branch and manual-event guards reject other contexts; there are no target or shell inputs. An authorized Actions operator must dispatch it because the connected tools expose no dispatch operation.

Review the sanitized JSON in the job log/step summary. `deploymentReady` is always false: this evidence collector never approves or starts a deployment. Exit code 2/red status is intentional even when metadata collection succeeds: this tool cannot attest restore, runtime provenance or human target approval. It never supplies a green deployment-readiness signal. A successful metadata query alone cannot make readiness green. Supply the report to the reviewer; do not paste secrets or raw production logs.

## Safety boundary

Only `contents: read` GitHub permission, credential persistence disabled on checkout, bounded job/command timeouts, and existing secret injection. No application dependency installs, code pulls, service starts/restarts, migrations, seeds, live leads, provider sends, backup creation or persistent permissions/credentials. SSH workflows use the existing deployment trust-on-first-use host-key mechanism, emit only public fingerprints and still require owner confirmation of the intended target. Raw SSH stdout/stderr is held in runner-private temporary files, parsed/reconstructed through an allowlist and deleted on exit; raw files are never uploaded. No production action has run as part of implementation.

## Verification

The report now includes a fixed `backup.reason`: unsupported/nonstandard endpoint, unavailable AWS CLI, failed instance-scoped metadata request, invalid/mismatched instance metadata, disabled retention, missing restore point, or metadata available. No raw AWS error or connection string is emitted. These describe the inspection result, not proof that backups are absent. If metadata is unavailable, an authorized operator must check the existing database's RDS backup retention/latest-restorable time and existing recovery-test evidence. This tool never creates a backup or restores a database.

`node --test scripts/production-preflight.test.mjs` runs entirely locally with mocked SSH, database/provider fixtures and canary secret/customer text. It checks fail-closed readiness, metadata-only calls, error redaction, and workflow guards. Standard automatic CI also runs these tests without production secrets. Existing application CI remains enabled. Production authentication, topology, backup recovery, schema and deployment identity remain unverified until the manual inspection actually runs.

Automatic deployment now uses the separate [deployment runbook](deployment.md). This diagnostic remains read-only and never replaces the release backup, migration or health gates.
