<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-clarify

## Purpose

Resolve open spec, stack, dependency, or architecture questions.

## Preconditions

- Open questions exist in `.hyperflow/questions/`
- User is available to answer

## Actions

1. Read unresolved files in `.hyperflow/questions/`.
2. Ask remaining blocking questions.
3. Record answers as atomic decisions in `.hyperflow/decisions/`.
4. Mark related questions as resolved.
5. Update affected specs if needed.

## Safety Boundaries

**Must NOT:**

1. Ask non-blocking questions.
2. Skip recording decisions atomically.
3. Leave questions unresolved without reason.

## Acceptance Criteria

- Resolved questions are marked answered.
- Decisions are atomic and traceable.
- Affected specs reference the new decision ID.

## References

- Canonical implementation: `src/commands/hf-clarify.ts`
- Agent: `product-interviewer`
