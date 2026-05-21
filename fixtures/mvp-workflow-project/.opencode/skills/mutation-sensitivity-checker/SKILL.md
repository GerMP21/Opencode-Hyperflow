<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# mutation-sensitivity-checker

## Purpose

Check test sensitivity to code mutations.

## Inputs

- Source code
- Test suite

## Outputs

- Mutation score
- Sensitivity report

## Preconditions

- Code is testable
- Tests exist

## Safety Boundaries

**Must NOT:**

1. Skip equivalent mutant detection.
2. Ignore timeout limits.
3. Modify original code.

## References

- Used by: `ablation-analyst`
