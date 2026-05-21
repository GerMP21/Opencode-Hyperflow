<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# gherkin-writer

## Purpose

Write Gherkin feature files for behavior-driven development.

## Inputs

- Acceptance criteria
- User journeys

## Outputs

- `.feature` files with scenarios
- Step definition guidance

## Preconditions

- Acceptance criteria exist
- BDD framework selected

## Safety Boundaries

**Must NOT:**

1. Write scenarios for internal logic.
2. Include implementation details.
3. Skip negative scenarios.

## References

- Used by: `bdd-writer`
