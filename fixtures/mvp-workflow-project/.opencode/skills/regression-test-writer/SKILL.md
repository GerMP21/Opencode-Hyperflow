<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# regression-test-writer

## Purpose

Write tests to prevent regression of fixed bugs.

## Inputs

- Bug report
- Fix description
- Affected code

## Outputs

- Regression test cases
- Edge case coverage

## Preconditions

- Bug is understood
- Fix is implemented or planned

## Safety Boundaries

**Must NOT:**

1. Skip the original failure case.
2. Write tests that pass before fix.
3. Ignore related code paths.

## References

- Used by: `build-engineer`
