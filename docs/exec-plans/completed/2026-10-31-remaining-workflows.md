# Remaining workflows and release correctness

Status: completed local engineering scope; external activation remains excluded
Owner: Codex root and parallel module agents
Created: 2026-10-31
Last updated: 2026-10-31

## Outcome

Complete safe internal workflows and release-correctness gaps while preserving the retained draft PR work, then verify actual persistence and browser behavior on fresh fixture data.

## Baseline and authorization

Remote main remains frontend 50df85d and backend d4ed614. Draft PR73/frontend f9756d8 and
PR82/backend 6e3d5a0 remain open, unmerged and mergeable. Local branches
feat/remaining-workflows-20261031 preserve those complete changes. October31 authorizes
implementation/testing and parallel agents; updated publication, merge, deployment, live customer
communications, production data mutations, credentials and paid provider calls remain excluded.
No independent Diarch360 work or live schema is assumed. CRM cutoff
2026-10-21T13:05:01.909Z, unassigned routing and idempotency remain unchanged.

## Plan

Audit module boundaries, implement the scoped workflows, integrate shared schema and navigation, run fresh final API/browser/repository gates, and record exact remaining external decisions.

## Remaining-task matrix and ownership

| Module / owner                                    | Evidence and paths                                                                                                                                        | Acceptance                                                                                                                                                                                                                      | Status / dependency                                            |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| customer_project_documents                        | `src/modules/documents`, `src/modules/estimates`, FE `features/documents`: unbounded history, stale review/context and nonatomic audits                   | Stable scoped cursor/filter/history; authoritative latest flag; shared group review/version lock; missing storage503; atomic estimate+snapshot+audit+optional payment milestone                                                 | Complete; API/browser failure/concurrency checks pass          |
| planner_jobs_ai                                   | `src/modules/ai-planner`, FE `features/ai-planner`: expired leases, hidden unfinished jobs, legacy mutation fences and ambiguous cleanup                  | Owned read recovers expired lease without provider replay; unfinished visibility; idempotent close; concurrent legacy fencing; cleanup only proven-unpublished files; safe age/transition signals                               | Complete; live paid provider verification excluded             |
| consultation_proposal_franchise + lifecycle_ui    | `src/modules/project-workflows`, `src/modules/franchise`, FE `features/project-workflows`: missing consultation/proposal and franchise triage persistence | Authenticated manual scheduling/attendance/assessment; immutable verified BOQ proposal versions; actual homeowner decision; scoped history/revisions; safe public franchise receipt/idempotency and platform-only triage        | Complete; no CRM sales/contract/payment side effects           |
| backend_privacy_security                          | `src/modules/account`, `src/modules/user-action`, FE `features/account`: unbounded export, activity races and no erasure-request workflow                 | Complete streamed keyset export with cutoff/no truncation/cancel; deterministic tracking; own erasure request/withdrawal and platform triage with explicit execution unsupported                                                | Complete; actual deletion awaits retention policy              |
| integration_qa                                    | `test/jest-workflows.json`, `scripts/prepare-workflow-fixture.mjs`, both `.github/workflows`: absent persisted/browser CI                                 | Empty-only disposable DB migration helper + safety tests; API acceptance CI; representative provider-free browser CI; independent large-export/lifecycle/auth/failure/concurrency review                                        | Complete; new CI configuration not published/executed remotely |
| root                                              | `src/infrastructure/diagnostics`, `src/modules/operations`, `prisma/migrations`, FE `features/operations`: raw logs and missing readiness                 | Server request IDs and fixed route/status/duration logs without raw URL/body/error/PII; storage failure signals; scoped queue/configuration readiness; additive migrations; discoverable UI; final fresh DB/browser/build/tests | Complete; source/config/API/browser acceptance verified        |
| contractor roster / customer_project_documents    | `src/modules/contractors`, FE `features/contractors`: prior contractor placeholder without persistence                                                    | Private org roster, internal review, self-reported availability and same-org project planning/cancel; homeowner contacts redacted; no dispatch                                                                                  | Complete provider-free internal foundation                     |
| package catalog / consultation_proposal_franchise | `src/modules/service-packages`, FE `features/service-packages`: prior catalog placeholder without versioned persistence                                   | Admin draft/version/explicit publish/archive, immutable terms, safe public catalog/no checkout                                                                                                                                  | Complete; actual commercial data/release still required        |
| External activation                               | No provider/gateway/equipment/verified contractor roster                                                                                                  | Honest unconfigured states; no false delivery, payment, stream, dispatch or signature                                                                                                                                           | Provider/business decision, not simulated                      |
| Historic planner data                             | `src/modules/ai-planner/audit/legacy-planner-audit.sql`, planner README: historical orphans and String timestamps                                         | Read-only aggregate audit and staged safe conversion/FK plan; no guessed historic conversion/deletion                                                                                                                           | Audit/plan only; production inspection not authorized          |

## Acceptance checklist

- [x] Every new workflow persists and audits actual authenticated actions; scope/negative tests pass.
- [x] New schemas are additive, clients generated, all migrations applied to fresh disposable DB.
- [x] Repeated, concurrent, interrupted, stale revision and rollback paths behave truthfully.
- [x] Large history is bounded in memory and complete; cancellation stops work.
- [x] New internal states do not claim external delivery, legal signature, payment or CRM outcome.
- [x] Full backend/frontend final gates plus actual API/browser flows and independent review pass.
- [x] Remaining provider/retention/commercial/CRM policy decisions are explicit, not fake success.
- [x] Preserve previous work and production safeguards; keep new commits local.

## Verification

All integration tests use explicit loopback5439 grihabandhu_fixture, synthetic identities and
provider fixtures. Root coordinates one DB/browser lease at a time. QA adds real API CI and
representative browser CI; these do not replace paired final-head local browser/API evidence.
Full npm verify / pnpm verify and backend test-inclusive tsc run only after agents settle.

## Progress log

- 2026-10-31: Reconciled both remote mains and PR states; started five module/QA agents and
  one disjoint lifecycle UI child. Posted readable full matrix and ownership in thread.
- 2026-10-31: All eight engineering checklist items passed; fresh database37 migrations/66 tests,
  paired browser26 and standalone browser14 passed on final sources. Added provider-free CI
  gates, updated quality/debt evidence, resolved independent review findings and retained all
  previous work. Local commits and evidence location are returned in the final handoff.
- 2026-10-31: First fresh disposable DB applied35 migrations including internal workflow schema;
  new erasure-request and contractor/package tables are additive. Final fresh37-migration run subsequently passed all66 API tests across13 suites. Focused planner/diagnostic/privacy/document checks passed.

## Decision log

Internal manual consultation/proposal/triage records and erasure requests are safe engineering
choices within this task. They create no invitations, legally executed contracts, payments,
franchise approval, deletion or CRM stage updates. External activation and real record-retention
rules need specific policy/provider setup. Native engine downloads previously returned proxy403;
authored SQL and generated clients are tested locally; no production migration is attempted.

## Results

- Backend full `pnpm verify`: 413 tests in56 suites, production build, ESLint, formatting and
  repository harness passed. Separate test-inclusive TypeScript check passed. Seven existing
  design-test lint warnings remain; changed-source diagnostics have no new warning.
- All37 authored migrations applied to a genuinely empty disposable PostgreSQL16 database.
  Real HTTP/service/database acceptance passed66 tests across13 suites, including scope,
  large/microsecond history, cancellation, concurrency, stale revisions and atomic rollback.
  This is authored-SQL acceptance, not native Prisma migration-history or production evidence.
- Frontend full `npm run verify`: 467 tests in64 files, production build, typecheck and harness
  passed after the final independently observed tour hydration correction.
- Paired real browser→Next→Nest→PostgreSQL→private-disk acceptance passed26 desktop/mobile cases.
  This final26-case run includes the footer enquiry-link correction and tour hydration fix;
  package publication/error scenarios assert real enquiry-link destinations.
- Standalone deterministic frontend browser regression passed14 desktop/mobile cases on the
  final sources, with no hydration/uncaught-error log. An earlier observed saved-tour mismatch
  was fixed and has11 focused SSR/hydration/dismissal checks. Design revision regression adds
  two passed desktop/mobile cases. The final browser coverage totals42 unique cases across
  these three configurations; repeated package checks are not counted again.
- Deployment/preflight/fixture safety gates passed33 tests. Provider-free PostgreSQL acceptance
  and representative desktop/mobile browser CI jobs were authored. New branch CI has not run
  remotely because new publication is not authorized. Full paired CI awaits approved companion
  refs; existing PR73/82 checks are historical and do not validate these new changes.
- Independent module/source/privacy/security/UI reviews found and resolved draft visibility,
  account cache isolation, microsecond pagination, malformed planner success, stale inbox,
  erasure paging, persisted-tour hydration and raw diagnostic leakage issues. No unresolved blocking finding remains
  within the implemented scope. Real providers and production identity remain untested.

The final handoff records both local commit IDs and evidence location. Tests ran on the frozen
source tree immediately before local commits; all testing
uses synthetic loopback fixtures; no remote branches, deployments or production records changed.

## Schema and setup requirements

Three new append-only migrations add internal workflow persistence:

- `20261031093000_internal_project_workflows`: consultations, immutable proposal records,
  franchise triage and request correlation.
- `20261031100000_account_erasure_requests`: review requests without erasure execution.
- `20261031110000_contractor_planning_and_packages`: private roster/plans and immutable
  commercial draft/publication versions.

The Prisma client is regenerated. No new external credentials/provider configuration are
required for these internal workflows. Existing private object-storage configuration still
applies. Deploying compatible frontend/backend code or applying migrations requires a separate
approved release. Tables retain real records on application rollback; do not drop populated
workflow/audit tables. No historical planner cleanup/FK/date conversion is bundled.

Reproducible provider-free gates and their fail-closed database requirements are documented in
[workflow acceptance](../../testing/workflow-acceptance.md). No production setup was attempted.

## Remaining decisions and activation work

| Remaining item                   | Exact dependency / why it cannot be activated here                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New PR publication               | October31 authorizes implementation/tests only. Existing draft PR73/82 stay untouched; parent must confirm updated push scope.                                                              |
| Email/SMS notifications          | Approved provider, sender/recipient consent, templates and external delivery authorization. Inbox/preference persistence is implemented.                                                    |
| Payments                         | Approved gateway and merchant/settlement/refund contract. Recorded manual milestones do not verify online payment.                                                                          |
| Camera monitoring                | Provisioned equipment/stream endpoints and access/retention policy; no fake live feed.                                                                                                      |
| Contractor operations            | Actual vetted roster data, credential-verification process and dispatch/acceptance policy. Internal review/plans do not reserve or dispatch.                                                |
| Actual account deletion          | Approved retention rules for shared financial/project/audit records and separately authorized erasure execution. Review workflow does not delete.                                           |
| Commercial/legal publication     | Approved real package scope/prices/terms plus privacy/service policy text and authorized release. No real catalog or legal claims are invented.                                             |
| Legal contract and CRM lifecycle | Approved signature/legal process plus versioned CRM sales qualification, attribution and project-handoff contract. Internal proposal decisions are not a signed contract or CRM transition. |
| Historical planner integrity     | Authorized read-only production audit before FK enforcement and timestamp conversion. Audit SQL/plan is ready; no guessed timezone conversion or cleanup.                                   |
| Production observability         | Approved metrics/traces/alert destination and SLOs. Privacy-safe diagnostic signals/readiness are implemented, external alerting is not configured.                                         |
| Native migration CLI             | Native engine download previously failed with proxy403. Generated client and37 SQL migrations are fixture-verified; native migration history/production execution not claimed.              |
