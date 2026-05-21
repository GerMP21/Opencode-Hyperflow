<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-next

## Purpose

Implement next unblocked task.

## Description

Equivalent to:

```text
/hf-implement next
```

## Preconditions

- Task graph exists with unblocked tasks

## Safety Boundaries

**Must NOT:**

1. Skip dependency checks.
2. Override task priority without reason.

## Acceptance Criteria

- Selects task according to priority, dependencies, risk, and testability.

## References

- Canonical implementation: `src/commands/hf-next.ts`
- Agent: `build-engineer`
