# Product Capability Map

This is a navigation map, not a substitute for endpoint-level Swagger. Routes
use the `/api/v1` prefix unless noted.

| Capability             | Route area                            | Owner                                                                   | Status                                                                                  |
| ---------------------- | ------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Health                 | `/health`                             | `src/modules/health/`                                                   | Implemented, public                                                                     |
| Authentication         | `/auth/*`, `/callback`                | `src/modules/auth/`                                                     | WorkOS login, callback, session auth, and logout implemented; direct register is a stub |
| WorkOS synchronization | `/webhooks/workos`                    | `src/modules/webhooks/`                                                 | Implemented, public webhook boundary                                                    |
| Users                  | `/users`                              | `src/modules/users/`                                                    | Implemented                                                                             |
| Organizations          | `/organizations`                      | `src/modules/organizations/`                                            | Invitation flow implemented                                                             |
| Projects               | `/projects`                           | `src/modules/projects/`                                                 | Implemented with tenant and permission controls                                         |
| Project operations     | `/projects/:projectId/*`              | `boq`, `designs`, `payments`, `live-monitor`, `dashboard`, `ai-planner` | Implemented modules; verify individual service behavior                                 |
| Materials              | `/materials`                          | `src/modules/materials/`                                                | Implemented                                                                             |
| Notifications          | `/notifications`                      | `src/modules/notifications/`                                            | Implemented with preferences and read state                                             |
| Public intake          | `/contact`, `/franchise/applications` | `contact`, `franchise`                                                  | Implemented, public                                                                     |

For request/response schemas, authorization decorators, and exact status codes,
inspect the controller and generated Swagger document. Update this table when a
module or route area is added, removed, or changes maturity.
