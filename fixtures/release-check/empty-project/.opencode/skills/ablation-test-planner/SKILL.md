<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# ablation-test-planner

## Purpose

Plan ablation testing strategy.

## Inputs

- Critical behaviors
- Test coverage

## Outputs

- Ablation test plan
- Target behaviors list

## Preconditions

- Critical behaviors identified
- Tests exist

## Safety Boundaries

**Must NOT:**

1. Plan destructive ablations.
2. Skip restoration steps.
3. Ignore test dependencies.

## References

- Used by: `ablation-analyst`
