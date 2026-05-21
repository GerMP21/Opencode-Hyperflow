<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-implement

## Purpose

Implement one task.

## Inputs

```text
Optional: task-id
If omitted, implements next unblocked task.
```

## Preconditions

- Task graph exists
- Task is unblocked
- Specs are available

## Actions

1. Resolve task.
2. Load related atomic specs.
3. Generate test first.
4. Run targeted test and confirm failure.
5. Implement minimal code.
6. Run targeted test and confirm pass.
7. Run related tests.
8. Update task status.
9. Update handoff.

## Safety Boundaries

**Must NOT:**

1. Skip test generation.
2. Implement before confirming test failure.
3. Leave task status unupdated.

## Acceptance Criteria

- Implementation starts with test generation unless task is explicitly exempt.
- Test failure is confirmed before implementation.
- Task status is updated.
- Diffs are minimal.

## References

- Canonical implementation: `src/commands/hf-implement.ts`
- Agent: `build-engineer`
