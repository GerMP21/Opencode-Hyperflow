<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# bdd-test-writer

## Purpose

Write behavior-driven development tests.

## Inputs

- Gherkin scenarios
- Step definitions

## Outputs

- BDD test implementations
- Step definition code

## Preconditions

- Gherkin features exist
- BDD framework is configured

## Safety Boundaries

**Must NOT:**

1. Skip step definitions.
2. Write implementation-specific tests.
3. Ignore scenario context.

## References

- Used by: `bdd-writer`
