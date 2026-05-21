<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# test-library-selector

## Purpose

Select appropriate testing libraries for the stack.

## Inputs

- Stack information
- Existing dependencies
- Test requirements

## Outputs

- Recommended test libraries
- Configuration guidance

## Preconditions

- Stack is detected
- Test strategy is defined

## Safety Boundaries

**Must NOT:**

1. Force unnecessary library changes.
2. Skip existing convention detection.
3. Recommend unmaintained libraries.

## References

- Used by: `test-strategist`
