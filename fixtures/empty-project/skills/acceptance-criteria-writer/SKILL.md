<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# acceptance-criteria-writer

## Purpose

Write clear, testable acceptance criteria for specifications.

## Inputs

- User stories or feature specs
- Edge cases

## Outputs

- Gherkin-style acceptance criteria
- Test expectations

## Preconditions

- Specs are defined
- User goals are clear

## Safety Boundaries

**Must NOT:**

1. Write implementation-specific criteria.
2. Skip negative test cases.
3. Use ambiguous language.

## References

- Used by: `spec-architect`, `bdd-writer`
