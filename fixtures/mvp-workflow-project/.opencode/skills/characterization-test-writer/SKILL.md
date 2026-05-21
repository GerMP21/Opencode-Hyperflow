<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# characterization-test-writer

## Purpose

Write characterization tests for legacy code.

## Inputs

- Legacy code
- Observed behavior

## Outputs

- Characterization tests
- Behavior documentation

## Preconditions

- Code is executable
- Behavior is observable

## Safety Boundaries

**Must NOT:**

1. Assume correct behavior.
2. Skip edge cases.
3. Modify code before testing.

## References

- Used by: `build-engineer`
