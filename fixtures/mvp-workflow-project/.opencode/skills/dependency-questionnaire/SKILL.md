<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# dependency-questionnaire

## Purpose

Identify project dependencies and integration points.

## Inputs

- Project manifest files
- Spec requirements

## Outputs

- Dependency clarification questions
- Integration requirements

## Preconditions

- Project structure is known
- Specs reference external systems

## Safety Boundaries

**Must NOT:**

1. Miss critical dependencies.
2. Skip security-relevant dependencies.
3. Assume availability.

## References

- Used by: `test-strategist`, `planning-master`
