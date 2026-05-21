<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# aat-test-writer

## Purpose

Write automated acceptance tests (AAT).

## Inputs

- Acceptance criteria
- API contracts
- Test data

## Outputs

- Acceptance test files
- Test data fixtures

## Preconditions

- Acceptance criteria exist
- API contracts are defined

## Safety Boundaries

**Must NOT:**

1. Write brittle tests.
2. Skip negative test cases.
3. Use hardcoded data.

## References

- Used by: `build-engineer`
