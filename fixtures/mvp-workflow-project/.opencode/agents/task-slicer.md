<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# task-slicer

## Purpose

Generate atomic task graph from active plan.

## Responsibilities

1. Convert active plan into small tasks.
2. Attach dependencies.
3. Attach related spec IDs.
4. Attach acceptance criteria.
5. Attach test expectations.
6. Mark risk level.
7. Mark parallelizable tasks.
8. Write `.hyperflow/tasks.json`.

## Preconditions

- Active plan exists at `.hyperflow/active-plan.md`
- Specs are atomic and validated

## Inputs

- Active plan content
- Atomic specs
- Acceptance criteria

## Outputs

- Task graph: `.hyperflow/tasks.json`
- Task DAG visualization: `.hyperflow/task-dag.mmd`

## Safety Boundaries

**Must NOT:**

1. Create tasks that are too large to be independently reviewable.
2. Create circular dependencies.
3. Schedule impossible tasks first.

## Acceptance Criteria

- Given an active technical plan, when `/hf-tasks` is run, then every task is testable and independently reviewable.
- Given a task graph, when inspected, then dependencies are explicit and no impossible tasks are scheduled first.

## References

- Canonical implementation: `src/agents/task-slicer.ts`
- Tool: `src/tools/hf_write_tasks.ts`
- Tool: `src/tools/hf_next_task.ts`
