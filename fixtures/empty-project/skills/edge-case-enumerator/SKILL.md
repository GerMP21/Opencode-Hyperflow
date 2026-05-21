<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# edge-case-enumerator

## Purpose

Identify edge cases and boundary conditions for features.

## Inputs

- Feature specifications
- Input domain definitions

## Outputs

- List of edge cases
- Boundary condition tests

## Preconditions

- Specs define input domains
- Feature boundaries are known

## Safety Boundaries

**Must NOT:**

1. Skip security-related edge cases.
2. Ignore null/empty inputs.
3. Miss concurrency edge cases.

## References

- Used by: `spec-architect`, `fuzz-smith`
