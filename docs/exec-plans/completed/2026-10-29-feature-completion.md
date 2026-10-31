# Feature audit and completion

Status: completed historical implementation slice; residual capability map superseded October31
Owner: Codex
Created: 2026-10-29
Last updated: 2026-10-31

The [October31 completion and activation map](2026-10-31-remaining-workflows.md) supersedes the remaining-capability classifications below. This file preserves the original verified scope and evidence.

## Outcome

Map the existing construction consultation and project portal, repair broken promised flows,
and complete controls backed by existing contracts. Changes stay on
`feat/feature-completion-20261029`; no deployment, merge, customer communications,
production writes, credential creation or paid provider calls.

## Evidence and scope

Baseline frontend `50df85d`, backend `d4ed614`. Both worktrees were clean.
Sources: product catalog, enquiry contract, design revision spec, active BOQ/planner
plans, route handlers, controllers, services and tests. Old active plans often describe
already implemented code; their unchecked deployment steps are not evidence of missing code.

## Gap and acceptance checklist

| Priority  | Capability / code evidence                                                                                                          | Classification                 | Acceptance / action                                                                                                                                                   |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0        | `lib/client/project-access-context.tsx`, `PermissionGate.tsx` grant access from empty permissions or browser storage                | Broken invariant               | Explicit backend permission required for can/canAll/canAny and pages, including poisoned storage and empty roles                                                      |
| P0        | `ProjectDetailView.tsx`, `OverviewTab.tsx` mark demo converted before checking response                                             | Broken flow                    | Conversion success requires confirmed REGULAR backend response; failures remain visible and do not unlock browser state                                               |
| P1        | GST form disables submit/reset; DTO accepts only code and integer percentage                                                        | Incomplete existing flow       | Platform-admin can record immediate rate, retry errors, reload history; org admin reads only; unsupported dates never sent                                            |
| P1        | `orgadmin-settings` unavailable although GET/PATCH organizations/me exists                                                          | Incomplete existing flow       | Load actual organization state, save trimmed state, retain edits on failure, reload persisted value, no tenant in payload                                             |
| P1        | Four BOQ analysis subtabs are placeholders despite computed lines/totals                                                            | Incomplete existing flow       | Material quantities grouped by material/unit, rate build-up, actual wastage/margin/discount and server tax totals; empty/error/retry states                           |
| P1        | Staff AI Planner tab placeholder although planner APIs and UI exist                                                                 | Incomplete existing flow       | Reuse real scoped planner; permission checks, restore and error states; no invented risk/savings metrics                                                              |
| P1        | Planner hook can hydrate over live work and leak stale work after clear/project change; timed progress stages claim unreported work | Broken recovery flow           | Guard stale responses, cancel on unmount, expose restoration failures/retry and preserve new interview; elapsed wait replaces unreported stages                       |
| P1        | Documents upload/storage/approval missing                                                                                           | Completed continuation         | Private PDF/PNG/JPEG library, immutable versions and terminal reviews; deletion/retention policy remains separate                                                     |
| P1        | Notifications/preferences lack persistence                                                                                          | Completed in-app continuation  | Private inbox/read state and own preferences; external email/SMS providers, templates and recipient policy remain external dependencies                               |
| P1        | Camera metadata/site logs exist, video streaming/recording/AI detection do not                                                      | External dependency            | Needs provisioned cameras, streaming/storage provider and access contract; retain honest state                                                                        |
| P1        | Contractor directory/dispatch lacks availability/credential/assignment contract                                                     | Product dependency             | Needs contractor identity, verification and dispatch lifecycle; suppliers are not contractors                                                                         |
| P1        | Analytics placeholder despite existing dashboard, payments and BOQ APIs                                                             | Completed existing flow        | Recorded analytics sections validate data, enforce individual permissions and support failure/retry; profitability/market feeds remain separate dependencies          |
| P2        | Payments manual; bank/escrow/online checkout absent                                                                                 | External dependency            | Approved gateway, settlement/webhook/refund contract and credentials required; preserve manual confirmation safety                                                    |
| P2        | Consultation calendar/attendance/site assessment and proposal/contract/lost/deferred lifecycle absent                               | Optional expansion             | Sales workflow owned by Diarch360; agree scheduling and handoff contracts before duplicating CRM                                                                      |
| P2        | Lead capture already has source/timeframe/plot/intent/consent, but no budget/ownership/serviceability/contact preferences           | Optional expansion             | Requires agreed qualification vocabulary, units and CRM payload version; preserve existing intake shape                                                               |
| P2        | Franchise capture implemented, follow-up lifecycle and portfolio-specific qualification absent                                      | Optional expansion             | Confirm responsible CRM workflow and ownership                                                                                                                        |
| P2        | Attribution, privacy and abuse controls                                                                                             | Completed scoped continuation  | Caller-validated attribution, own account export/activity opt-out/clear and shared PostgreSQL limits; full retention-based deletion and CRM funnel policy remain open |
| P2        | Planner generation synchronous                                                                                                      | Completed durable continuation | Persisted queue/worker, fenced leases, short polling and interrupted recovery; no uncertain provider replay; legacy sync API retained for compatibility               |
| P2        | Direct register returns 501 but Swagger promises registration                                                                       | Documentation defect           | Describe unsupported endpoint and direct users to hosted AuthKit sign-up; do not create parallel password auth                                                        |
| P2        | Old debt says frontend SQLite/Prisma coexist though those dependencies are removed                                                  | Stale documentation            | Refresh tracker based on current code                                                                                                                                 |
| P1        | Drawing detail modal substitutes seeded reviewers, approvals, revisions and sizes                                                   | Completed continuation         | Only recorded artifact metadata is shown; absent facts say Not recorded                                                                                               |
| P1        | Staff construction Milestones tab still a placeholder despite existing API                                                          | Completed continuation         | Actual stages with permission-gated create/edit/confirmed delete, UUID creation retries and atomic audit; homeowner remains read-only                                 |
| P2        | Published service packages and paid revisions unavailable                                                                           | Business/provider dependency   | Approve commercial package scope/pricing/terms and any payment contract before publication or charging                                                                |
| Preserved | Contact durable outbox automatic CRM handoff                                                                                        | Implemented                    | Keep cutoff `2026-10-21T13:05:01.909Z`, idempotency, unassigned leads/tasks and no outreach; no replay                                                                |
| Preserved | Milestones, dashboard, designs/revision review, site logs, materials, estimates/versions/approval                                   | Implemented                    | Run existing regression suites; homeowner milestones remain read-only and revision review architect-only                                                              |

## Plan

- [x] Inspect instructions, plans, implementation and existing tests; create feature branches.
- [x] Repair permission and conversion invariants with negative tests.
- [x] Complete settings, GST, BOQ analysis, recorded analytics and scoped staff planner.
- [x] Repair planner recovery/interruption and registration docs.
- [x] Run final repository gates and isolated desktop/mobile browser acceptance.
- [x] Record actual evidence and residual dependencies; no production deployment.

## Verification

Frontend: npm run verify; focused unit tests; Playwright against a local fixture backend
with persisted fixture state and desktop/mobile runs. Backend: pnpm verify; isolated
controller/service tests. Real provider/CRM calls and shared database migrations are excluded.

## Decision log

- Reuse existing endpoint contracts and permissions. GST creation is immediate; scheduling dates
  are not supported by the current DTO and will not be invented in the UI.
- A broad feature request does not establish missing business policy or approve provider charges.
  Dependencies above remain explicit, never replaced by successful-looking placeholders.

## Risks and rollback

Permission repairs can hide features previously exposed by erroneous browser fallbacks;
correct role provisioning must be done through the existing authorization system.
Revert feature commits together if needed. The continuation prepares additive migrations; production rollout remains pending separate authorization.

## Progress log

- 2026-10-29: Implemented the backed existing flows, negative boundaries and safe fixture verification. No production deployment or customer writes.

## Results

The existing-contract implementation slice is complete; the broad request to complete
**all** missing features is not complete. Residual capability rows above remain open.

- Frontend `npm run verify`: harness, 388 tests across 47 files, production build
  and TypeScript check pass. No standalone frontend lint script is configured.
- Backend `pnpm verify`: harness, Prettier, ESLint, production build and 361 tests
  across 45 suites pass. Seven pre-existing warnings remain in design revision tests;
  changed/new files have no lint warnings.
- `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e:features`:
  14/14 desktop/mobile checks pass against a loopback fixture. Tests cover validation,
  save failure with retained edits, retries, empty BOQ, persisted reload, platform vs
  org-admin controls, denied and confirmed conversion, actual recorded analysis,
  failed planner restoration and interrupted generation recovery without a new call.
- Existing design revision browser regression: 2/2 desktop/mobile checks pass,
  including homeowner request, architect-only review, feedback, reload and quota.
- Backend full `tsc --noEmit --incremental false -p tsconfig.json`: passes, including tests.
- Backend isolated HTTP/PostgreSQL acceptance: 6/6 pass, including concurrent shared
  rates, no-op repeated submissions, tenant input rejection and audit rollback.
  The suite explicitly refuses remote databases and connects only to the disposable
  `grihabandhu_fixture` database at loopback port 5439. Existing migration SQL was
  applied only to that disposable database. The container is removed after testing.
- Visual inspection: settings, analytics, BOQ and staff planner screenshots are under
  frontend `test-results/features-*.png` (ignored test artifacts).
- `git fetch origin main` confirmed both starting revisions still match remote main.
  Work remains on `feat/feature-completion-20261029`; no push, PR, merge or deployment.
- Contact/outbox implementation, the activation cutoff, idempotency and assignment
  safeguards are unchanged. Live CRM/WorkOS/OpenAI/Twilio deliveries were not tested
  or invoked; browser APIs are fixtures, while the separate HTTP tests use real
  controllers, guards, services, audit and PostgreSQL.

### Continuation

See [persisted workflows](../completed/2026-10-29-persisted-workflows.md) for the second implementation and
cumulative evidence. The initial gate counts above describe the first commit only.
The continuation adds two additive migrations and a regenerated Prisma client; native migration CLI
execution is proxy-blocked, while authored SQL is tested against the isolated real DB.

### Decisions still needed

- Published packages/paid revisions: agree commercial scope, pricing, terms and any payment contract.
- Full account deletion/storage pruning: agree retention for shared projects, finances and audit.
- Email/SMS: approve provider, recipients, opt-in, templates and delivery contract.
- Checkout: approve gateway, settlement/webhook/refund contract and credentials.
- Camera streaming: provision equipment/provider and decide access/recording retention.
- Contractor dispatch: establish verified roster, availability and assignment lifecycle.
- Consultation/proposal/franchise sales states and richer qualification/funnel fields: agree
  ownership and a versioned Diarch360 handoff. Existing automatic intake stays unassigned with
  cutoff `2026-10-21T13:05:01.909Z`; no historical replay or outreach.

These are external setup/business-policy decisions, not blockers for the implemented in-app flows.
No production migration, deployment, merge, real customer data mutation or paid provider check is
authorized by this implementation request. Broad completion remains open for the listed capabilities.
