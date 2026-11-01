# Provider-free persisted workflow acceptance

The `Quality / Persisted workflow acceptance` job provisions disposable PostgreSQL 16,
applies the repository migration SQL to an empty fixture schema, compiles the fixture app and
runs `test/jest-workflows.json`. It uses the real Nest controllers, services, authorization,
audit, Prisma and private disk. Identity and AI providers are deterministic test doubles.
No application `.env`, repository secrets, customer communications or paid providers are used.

The normal `pnpm verify` Jest configuration has `rootDir: src`; it does **not** run these
HTTP/database suites. The separate job is required evidence, not an alias for the unit gate.
`test/jest-workflows.json` includes the three existing isolated suites plus
`test/*.workflow-e2e-spec.ts`. Its setup rejects missing or unsafe fixture URLs instead of
reporting green tests that all skipped.

## Local fresh-database gate

From the backend repository, provision a fresh container (use another name if one already exists):

```sh
docker run --name grihabandhu-acceptance -d \
  -e POSTGRES_DB=grihabandhu_fixture \
  -e POSTGRES_USER=fixture -e POSTGRES_PASSWORD=fixture \
  -p 127.0.0.1:5439:5432 postgres:16-alpine
```

Wait for `docker exec grihabandhu-acceptance pg_isready -U fixture -d grihabandhu_fixture`
to succeed. Set only synthetic fixture variables in this shell:

```sh
export WORKFLOW_FIXTURE_DATABASE_URL=postgresql://fixture:fixture@127.0.0.1:5439/grihabandhu_fixture
export FEATURE_FIXTURE_DATABASE_URL="$WORKFLOW_FIXTURE_DATABASE_URL"
export DATABASE_URL="$WORKFLOW_FIXTURE_DATABASE_URL"
pnpm install --frozen-lockfile
node --test scripts/prepare-workflow-fixture.test.mjs
pnpm exec node scripts/prepare-workflow-fixture.mjs
pnpm run test:fixture:build
NODE_OPTIONS=--experimental-vm-modules pnpm exec jest --config test/jest-workflows.json --runInBand
```

`prepare-workflow-fixture.mjs` permits only `localhost`/`127.0.0.1`, port `5439`, database
`grihabandhu_fixture`, with no URL query/fragment overrides. It reads no `.env`, takes a schema
lock, refuses nonempty schemas and applies all migration SQL in one transaction. It never
resets, drops or reuses a nonempty database. This validates migration SQL against an empty real
database; it does not simulate Prisma migration-history deployment or upgrade production data.
If preparation has already succeeded, run acceptance against it or create a new disposable
container/database; do not turn the refusal into an automatic reset.

Suites sharing this fixture must run serially. A UI fixture server and a database suite must
not reset the same database concurrently. After all acceptance is complete:

```sh
docker rm -f grihabandhu-acceptance
```

## Paired browser gate and coverage limits

The frontend's ordinary CI now runs `playwright.features.config.ts` on desktop and mobile using
an in-repository HTTP fixture. It proves UI/auth parsing/error/reload behavior without assuming
an unpublished backend branch. It does not prove real backend persistence.

For complete browser → Next → Nest → PostgreSQL → private-disk acceptance, place both exact
reviewed repositories next to each other as `GrihaBandhu-frontend` and `GrihaBandhu-backend`,
prepare the fresh database above, install frontend dependencies and Chromium, then run from
the frontend:

```sh
npm ci
npx playwright install --with-deps chromium
npm run test:e2e:workflows
```

The workflow config compiles/starts the fixture Nest server on loopback `4314` and Next on
`3004`; it disables configured Google analytics. Record both `git rev-parse HEAD` values with
the result. This paired gate remains final-local until an explicit existing companion ref can
be approved for CI checkout. Never substitute remote `main` for unmerged matching APIs or
silently pin an old backend while asserting new frontend features.

These gates do not verify live WorkOS, AI providers, CRM delivery, SMS/email, payments,
camera streams, contractor dispatch, production migration upgrades or credentials/access
configuration. Those checks require separately approved setup and remain explicit limits.
