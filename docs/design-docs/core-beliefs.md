# Core Engineering Beliefs

These principles are intentionally few. Mechanical checks should enforce them
where possible; prose explains the intent that remains.

1. **Tenant isolation is a data boundary.** Organization-owned queries derive
   organization identity from the authenticated session and scope every read
   and write. A caller-provided ownership field is never authoritative.
2. **Parse and validate at boundaries.** HTTP inputs use DTO validation,
   environment inputs use Joi, WorkOS input is verified by its SDK, and
   webhook authenticity is checked before processing.
3. **Keep dependency direction obvious.** Controllers depend on services,
   modules may use common and infrastructure code, and common code never
   reaches into business modules.
4. **Prefer direct, inspectable paths.** Services use Prisma directly. Extra
   repository or abstraction layers need a demonstrated cross-cutting need,
   not speculative flexibility.
5. **Make failures explicit.** Invalid configuration fails startup, domain
   failures use specific Nest exceptions, and errors are never swallowed.
6. **Make important changes observable.** State-changing operations produce
   audit records. Reliability-sensitive integrations expose actionable logs
   without leaking secrets.
7. **Tests protect behavior and boundaries.** Add focused service tests for
   business rules and e2e tests for request-pipeline behavior. Static harness
   checks protect structural invariants.
8. **The repository carries its own context.** Architecture, product status,
   plans, and debt live beside the code and change with it.
