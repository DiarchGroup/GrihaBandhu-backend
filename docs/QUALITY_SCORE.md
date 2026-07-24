# Quality Scorecard

This baseline was established on 2026-07-24. Grades reflect repository evidence,
not production claims.

| Area                  | Grade | Evidence                                                               | Next improvement                                            |
| --------------------- | ----- | ---------------------------------------------------------------------- | ----------------------------------------------------------- |
| Build and type safety | B     | Strict null checks, Nest build, ESLint                                 | Enable remaining strict TypeScript checks deliberately      |
| Architecture          | B     | Documented layering plus `check:harness` boundaries                    | Add checks for module registration and route metadata       |
| Unit tests            | D     | Floor-plan generation has focused tests; most services do not          | Cover tenant-scoped and state-changing services first       |
| E2E tests             | D     | Starter suite exists                                                   | Add WorkOS-session, RBAC, and tenant-isolation scenarios    |
| Security              | B     | Global auth/RBAC guards, DTO validation, tenant helpers, audit service | Add automated negative authorization tests                  |
| Reliability           | C     | Fail-fast config, exception filter, HTTP logs                          | Add structured correlation, metrics, and integration health |
| Documentation         | B     | Indexed architecture, product, plans, security, reliability, and debt  | Keep score evidence current in feature PRs                  |

Grades are directional: A is strongly automated and exercised, B is established
with some gaps, C is partial, D is minimal, and F is absent or misleading.
