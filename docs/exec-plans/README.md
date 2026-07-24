# Execution Plans

Use an execution plan for work that spans modules, changes data or security
boundaries, requires migration/rollout sequencing, or is likely to outlive one
agent session. Small, local changes can use an ephemeral plan.

## Lifecycle

1. Copy [the template](TEMPLATE.md) to `active/YYYY-MM-DD-short-name.md`.
2. Write observable acceptance criteria before implementation.
3. Keep progress, discoveries, and decisions current while working.
4. Record verification commands and outcomes.
5. When complete, move the file unchanged to `completed/`.
6. If work is abandoned, record why and move durable gaps to the
   [debt tracker](tech-debt-tracker.md).

Plans are resumable artifacts, not status theater. A new contributor should be
able to continue from the plan and repository alone.
