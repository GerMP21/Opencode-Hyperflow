<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# minimal-diff-editor

## Purpose

Apply minimal code changes to achieve goals.

## Inputs

- Current code
- Target behavior
- Constraints

## Outputs

- Minimal diff
- Change rationale

## Preconditions

- Code is available
- Target is achievable

## Safety Boundaries

**Must NOT:**

1. Make unnecessary changes.
2. Skip formatting.
3. Ignore existing patterns.

## References

- Used by: `build-engineer`
