# Technical Debt Tracker

Track verified gaps that are not part of active work. Each item needs evidence
and an explicit removal condition.

| Area          | Gap                                                                                   | Evidence                                                       | Exit condition                                                                   |
| ------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Auth          | Direct registration remains a `501`; account creation uses the WorkOS AuthKit flow    | `src/modules/auth/auth.service.ts`                             | Remove or implement the direct registration endpoint and update the product spec |
| Tests         | Most feature services do not yet have focused unit coverage                           | `src/modules/*/*.service.ts` compared with `*.service.spec.ts` | Critical business and tenant-isolation branches have service tests               |
| E2E           | The starter e2e suite does not cover authenticated request, RBAC, or tenant isolation | `test/app.e2e-spec.ts`                                         | E2E fixtures exercise auth failure, permissions, and cross-tenant denial         |
| Observability | HTTP logs exist, but no trace/metric contract or request correlation is defined       | `src/main.ts`                                                  | Reliability signals and local inspection workflow are documented and tested      |
