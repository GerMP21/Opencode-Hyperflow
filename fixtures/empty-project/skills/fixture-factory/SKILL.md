<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# fixture-factory

## Purpose

Create test fixtures and factory methods.

## Inputs

- Data model
- Test requirements

## Outputs

- Fixture definitions
- Factory methods
- Test data generators

## Preconditions

- Data model exists
- Tests need data

## Safety Boundaries

**Must NOT:**

1. Create inconsistent fixtures.
2. Skip required relationships.
3. Use production data.

## References

- Used by: `build-engineer`
