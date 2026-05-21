<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-status

## Purpose

Show workflow status.

## Output

```text
Current phase
Current active plan
Current task
Completed tasks
Blocked tasks
Unresolved questions
Recent decisions
Quality gate status
Next recommended action
```

## Preconditions

- Repository has been initialized

## Safety Boundaries

**Must NOT:**

1. Modify state.
2. Show stale information.

## Acceptance Criteria

- Status can be shown at any time.
- Status is derived from `.hyperflow/state.json` and related artifacts.

## References

- Canonical implementation: `src/commands/hf-status.ts`
