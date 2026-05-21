<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# observability-planner

## Purpose

Plan observability and monitoring setup.

## Inputs

- Architecture
- Critical paths
- SLAs

## Outputs

- Monitoring strategy
- Alert definitions
- Dashboard specs

## Preconditions

- Architecture is defined
- SLAs are known

## Safety Boundaries

**Must NOT:**

1. Skip critical path monitoring.
2. Ignore alert fatigue.
3. Miss cost considerations.

## References

- Used by: `release-guardian`
