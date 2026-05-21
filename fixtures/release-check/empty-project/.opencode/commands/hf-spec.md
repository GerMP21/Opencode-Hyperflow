<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-spec

## Purpose

Convert freeform product intent into atomic specs.

## Inputs

```text
Freeform product description.
```

## Preconditions

- Repository has been initialized
- User provides product description

## Actions

1. Save raw PRD snippet under `.hyperflow/prd/`.
2. Normalize PRD.
3. Generate clarification questions if needed.
4. Generate atomic specs.
5. Generate acceptance criteria.
6. Generate edge cases.
7. Update state.

## Outputs

```text
.hyperflow/specs/SPEC-*.md
.hyperflow/questions/Q-*.md
.hyperflow/decisions/DEC-*.md
```

## Safety Boundaries

**Must NOT:**

1. Guess at requirements - create questions instead.
2. Skip edge case enumeration.
3. Modify existing code.

## Acceptance Criteria

- Atomic specs include problem, users, goals, requirements, non-goals, constraints, acceptance criteria, and edge cases.
- Open questions are stored separately from confirmed requirements.
- No code is modified.

## References

- Canonical implementation: `src/commands/hf-spec.ts`
- Agent: `spec-architect`
