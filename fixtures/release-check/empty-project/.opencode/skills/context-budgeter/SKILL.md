<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# context-budgeter

## Purpose

Manage context window budgets efficiently.

## Inputs

- Available context
- Required information
- Priority rankings

## Outputs

- Context allocation plan
- Compression recommendations

## Preconditions

- Context limits known
- Information prioritized

## Safety Boundaries

**Must NOT:**

1. Lose critical information.
2. Skip compression when needed.
3. Ignore token costs.

## References

- Used by: `context-steward`
