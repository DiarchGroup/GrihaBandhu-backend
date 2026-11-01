# Security Invariants

## Identity and Authorization

- WorkOS AuthKit is the identity source. `AuthGuard` validates the sealed session
  and attaches the authenticated user.
- Global organization and project RBAC guards enforce permission decorators.
- Only explicitly public routes use `@Public()`.
- `401` means no valid identity; `403` means an authenticated identity lacks
  permission.
- Enforcement reads `roles`/`permissions` off the WorkOS session, not the local
  `permissions` table. `src/common/constants/permissions.ts` and `prisma/seed.ts`
  are the local catalog only, so a new permission code must also be provisioned
  on the matching WorkOS role or every guarded route returns `403`.
- An absent `organizationId` is a normal state (a user mid-onboarding), not a
  wildcard. Never let a missing tenant widen a query; widen only on an explicit
  `isPlatformAdmin`.

## Tenant Isolation

- Derive organization identity from `AuthenticatedUser`.
- Do not accept organization ownership from a request body as authoritative.
- Scope every organization-owned read, update, and delete in the database
  query, rather than fetching broadly and checking afterward.
- Return not found for a resource outside the caller's tenant unless an endpoint
  intentionally requires a different disclosure policy.

## Stored Binary Artifacts

- Generated files are served only through authenticated, project-scoped routes.
  There is no static file directory and no public bucket.
- Resolve a file's owner from its own database row, then scope that owner through
  the same project access helper as any other read.
- An unknown identifier, a file belonging to another project, and a project
  outside the caller's scope all answer not found, so identifiers stay
  unenumerable and existence is never disclosed.
- Storage keys are built by the application, never taken from a request; the
  storage layer still rejects traversal-unsafe keys as defence in depth.

## Input, Secrets, and External Boundaries

- DTO validation uses whitelist, reject-unknown, and transform globally.
- Environment values are declared in Joi and accessed through namespaced config.
- Secrets stay in environment storage; `.env.example` contains placeholders.
- Verify webhook signatures before parsing an event as trusted.
- Never log credentials, sealed sessions, authorization headers, or webhook
  secrets.

## Verification Expectations

Security-sensitive changes need negative tests: unauthenticated, insufficient
permission, cross-tenant identifiers, invalid payloads, and replay/duplicate
delivery where relevant. Run `pnpm verify` before handoff.

## Construction enquiry integration

See [the intake contract](product-specs/contact-crm-intake.md). Public captures cannot choose tenant or owner. CRM credentials remain server-only; availability responses expose no configuration. Intake and sync routes remain platform-admin-only. Sales state belongs to the CRM, not client-supplied input.

## Persisted workflows and privacy

See [the workflow contract](product-specs/persisted-workflows.md). Private document downloads use signature-validated uploads and scoped attachments; in-app inbox/export/preferences are caller-only. Optional tracking enforces persisted opt-out and caller-validated project/organization attribution. Shared PostgreSQL rate counters fail closed and retain no raw request keys. Async planner workers revalidate current authority before provider calls and fence late writes.

## Account scope and internal records (2026-10-31)

Protected browser trees use a private cache per authenticated subject and active organization; the backend remains authoritative. Documents/estimate/proposal/contractor mutations use scoped locks and atomic audit. Homeowners cannot read draft proposals or private contractor contacts. Export uses bounded complete own-record pages; erasure requests never delete retained records. HTTP diagnostics exclude raw identifiers, query strings and errors. See [workflow boundaries](product-specs/remaining-workflows.md).
