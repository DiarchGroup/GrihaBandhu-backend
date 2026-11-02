# Product Capability Map

This is a navigation map, not a substitute for endpoint-level Swagger. Routes
use the `/api/v1` prefix unless noted.

| Capability              | Route area                                                        | Owner                                                                                | Status                                                                                                                      |
| ----------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Health                  | `/health`                                                         | `src/modules/health/`                                                                | Implemented, public                                                                                                         |
| Authentication          | `/auth/*`, `/callback`                                            | `src/modules/auth/`                                                                  | WorkOS login, callback, session auth, and logout implemented; direct register explicitly deprecated/unsupported             |
| WorkOS synchronization  | `/webhooks/workos`                                                | `src/modules/webhooks/`                                                              | Implemented, public webhook boundary                                                                                        |
| Users                   | `/users`                                                          | `src/modules/users/`                                                                 | Implemented                                                                                                                 |
| Organizations           | `/organizations`                                                  | `src/modules/organizations/`                                                         | Invitation flow implemented                                                                                                 |
| Projects                | `/projects`                                                       | `src/modules/projects/`                                                              | Implemented with tenant and permission controls                                                                             |
| Demo Project onboarding | `/projects/demo/*`, `/projects/mine`                              | `src/modules/demo-projects/`, `src/infrastructure/otp/`                              | Implemented; configured OTP provider with durable verification/provisioning recovery; development stub refuses production   |
| Project operations      | `/projects/:projectId/*`                                          | `boq`, `designs`, `payments`, `live-monitor`, `site-logs`, `dashboard`, `ai-planner` | Implemented modules; verify individual service behavior                                                                     |
| Materials               | `/materials`                                                      | `src/modules/materials/`                                                             | Implemented; tenant-scoped catalog, reads open to members, CRUD requires `material:manage`                                  |
| Planner BOQ estimates   | `/projects/:projectId/estimates/*`                                | `src/modules/estimates/`                                                             | Implemented; deterministic generation, versioned rate books, admin publish, and homeowner approval                          |
| Planner feasibility     | `/projects/:projectId/ai-planner/sessions/:sessionId/feasibility` | `src/modules/ai-planner/planner-feasibility.ts`                                      | Implemented; deterministic, read-only plot fit, coverage/FAR against indicative limits, phased timeline and 3D massing data |
| Public intake           | `/contact`, `/franchise/applications`                             | `contact`, `franchise`                                                               | Implemented, public                                                                                                         |

For request/response schemas, authorization decorators, and exact status codes,
inspect the controller and generated Swagger document. Update this table when a
module or route area is added, removed, or changes maturity.

The [public enquiry and CRM handoff contract](contact-crm-intake.md) documents anonymous capture, platform-admin intake and the disabled-by-default Diarch360 adapter.

- [Design revision requests and review](design-revisions.md): homeowner requests, staff feedback and included quota.

- [Registered state and shared GST management](recorded-project-tools.md): atomic state/audit changes, serialized immediate rates and safe retries.

- [Persisted project workflows and account controls](persisted-workflows.md): immutable documents, private in-app inbox, scoped privacy controls, durable planner jobs and shared request limits.

- [Remaining project and internal operations workflows](remaining-workflows.md): consultation/proposals, franchise triage, contractor planning, package drafts, privacy, diagnostics and recovery.
- [Account controls and erasure review](account-controls.md): complete bounded exports, tracking preferences, private caches and requests without deletion claims.
