<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# property-test-generator

## Purpose

Generate property-based tests.

## Inputs

- Function signatures
- Invariants
- Input generators

## Outputs

- Property tests
- Custom generators
- Shrinking strategies

## Preconditions

- Functions have identifiable properties
- Property framework is available

## Safety Boundaries

**Must NOT:**

1. Skip counterexample validation.
2. Ignore performance limits.
3. Miss edge properties.

## References

- Used by: `fuzz-smith`
