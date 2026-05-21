<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# task-dag-builder

## Purpose

Build directed acyclic graph of tasks with dependencies.

## Inputs

- Task definitions
- Dependencies
- Constraints

## Outputs

- Task DAG
- Mermaid visualization
- Execution order

## Preconditions

- Tasks are atomic
- Dependencies are known

## Safety Boundaries

**Must NOT:**

1. Create cycles in the graph.
2. Schedule impossible tasks first.
3. Ignore parallelization opportunities.

## References

- Used by: `task-slicer`
