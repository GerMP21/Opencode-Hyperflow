<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# architecture-planner

## Purpose

Design system architecture from specifications.

## Inputs

- Atomic specs
- Stack information
- Constraints

## Outputs

- Architecture documentation
- Module boundaries
- Data flow diagrams

## Preconditions

- Specs are validated
- Stack is known

## Safety Boundaries

**Must NOT:**

1. Over-engineer solutions.
2. Skip scalability considerations.
3. Ignore security boundaries.

## References

- Used by: `planning-master`
