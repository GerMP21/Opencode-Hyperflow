<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-review

## Purpose

Run independent review.

## Preconditions

- Implementation is complete
- Tests exist

## Checks

1. Spec compliance.
2. Test quality.
3. Security.
4. Maintainability.
5. Architecture consistency.
6. Overengineering.
7. Missing edge cases.
8. Behavior drift for refactors.
9. Regression quality for bugfixes.

## Outputs

```text
.hyperflow/verification/review.md
```

## Safety Boundaries

**Must NOT:**

1. Modify code by default (read-only).
2. Skip any review category.
3. Report without evidence.

## Acceptance Criteria

- Review is read-only by default.
- Output is written to `.hyperflow/verification/review.md`.

## References

- Canonical implementation: `src/commands/hf-review.ts`
- Agent: `review-sentinel`
