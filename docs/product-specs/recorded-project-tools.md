# Registered state and shared GST rate management

Last verified: 2026-10-29

## Contracts

`GET /organizations/me` reads the caller's own organization. `PATCH
/organizations/me` requires `project:create`, derives organization identity from
the authenticated session and accepts only a trimmed `state` of 1–100 characters.
State update and its audit record commit in one transaction. Names remain owned by
WorkOS. Unknown fields (including organization/tenant IDs) are rejected.

`GET /gst-rates` and `GET /gst-rates/:id` are authenticated reads. `POST
/gst-rates` requires platform-admin authority because the schedule is shared by all
tenants. The existing DTO accepts a code and an integer percentage from 0 to 100.
Changes take effect immediately; no scheduling dates are accepted. A per-code
PostgreSQL transaction lock serializes changes, including the first entry. A retry
of the current percentage returns that row without extra history or audit. Prior
rate closure, replacement and audit commit together or roll back together.

The direct registration endpoint remains unsupported (501); Swagger marks it
deprecated and directs callers to the hosted AuthKit login/registration flow.

## Verification

`test/feature-completion.e2e-spec.ts` uses real Nest HTTP validation and permission
guards with explicit test identity injection, real services/audit and an isolated
PostgreSQL database. It refuses non-loopback databases, any port other than 5439,
and any database other than `grihabandhu_fixture`. It checks unauthenticated,
non-admin, unknown/foreign-tenant payload, invalid/blank state, unsupported dates,
fractional rates, persisted reload, concurrent rate history and audit rollback.
It does not use shared configuration or WorkOS/provider calls.

Run only after provisioning a disposable local fixture and applying the existing
migrations to it:

```bash
FEATURE_FIXTURE_DATABASE_URL=postgresql://fixture:fixture@127.0.0.1:5439/grihabandhu_fixture pnpm test:e2e --runInBand feature-completion
```

Schema and migration history are unchanged by this feature completion work.
