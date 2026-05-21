<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-tasks

## Purpose

Generate atomic task graph.

## Preconditions

- Active plan exists
- Specs are validated

## Actions

1. Read atomic specs and active plan.
2. Create tasks.
3. Attach related spec IDs.
4. Attach acceptance criteria.
5. Attach dependencies.
6. Attach expected test types.
7. Write task graph.

## Outputs

```text
.hyperflow/tasks.json
.hyperflow/task-dag.mmd
```

## Safety Boundaries

**Must NOT:**

1. Create untestable tasks.
2. Create tasks without done conditions.
3. Create circular dependencies.

## Acceptance Criteria

- Every atomic spec maps to at least one task or explicit non-implementation note.
- Every task has a done condition.
- Every implementation task has test expectations.
- Tasks are dependency-aware.

## References

- Canonical implementation: `src/commands/hf-tasks.ts`
- Agent: `task-slicer`
