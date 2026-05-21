<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-plan

## Purpose

Generate technical plan through `planning-master`.

## Preconditions

- Atomic specs exist
- Decisions are resolved

## Actions

1. Read atomic specs.
2. Read atomic decisions.
3. Detect stack.
4. If no stack is identifiable, ask stack questions.
5. Generate architecture.
6. Generate data model.
7. Generate API contracts.
8. Generate risk register.
9. Create new plan version.
10. Activate plan if user approves.

## Outputs

```text
.hyperflow/plans/PLAN-*.md
.hyperflow/active-plan.md
.hyperflow/architecture/ARCH-*.md
.hyperflow/contracts/*
```

## Safety Boundaries

**Must NOT:**

1. Generate plans without reading specs.
2. Activate plans without approval.
3. Skip risk identification.

## Acceptance Criteria

- Plan maps to atomic specs.
- Plan respects selected or detected stack.
- Plan lists risks and assumptions.
- Plan identifies test strategy implications.

## References

- Canonical implementation: `src/commands/hf-plan.ts`
- Agent: `planning-master`
