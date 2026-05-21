<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# ci-gate-designer

## Purpose

Design CI/CD pipeline gates.

## Inputs

- Quality gates
- Test strategy
- Deployment targets

## Outputs

- CI configuration
- Gate definitions
- Failure handling

## Preconditions

- Quality gates defined
- CI platform selected

## Safety Boundaries

**Must NOT:**

1. Skip required gates.
2. Ignore parallelization.
3. Miss secret handling.

## References

- Used by: `release-guardian`
- Tool: `hf_generate_ci.ts`
