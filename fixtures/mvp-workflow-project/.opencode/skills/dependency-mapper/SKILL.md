<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# dependency-mapper

## Purpose

Map dependencies between tasks, modules, and components.

## Inputs

- Task definitions
- Module structure
- Spec requirements

## Outputs

- Dependency graph
- Critical path identification

## Preconditions

- Tasks are defined
- Architecture is planned

## Safety Boundaries

**Must NOT:**

1. Create circular dependencies.
2. Miss hidden dependencies.
3. Ignore external dependencies.

## References

- Used by: `task-slicer`, `planning-master`
