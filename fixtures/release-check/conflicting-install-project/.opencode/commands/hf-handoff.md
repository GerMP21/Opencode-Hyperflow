<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-handoff

## Purpose

Generate compact continuation summary.

## Output

```text
.hyperflow/handoff.md
```

## Preconditions

- State exists
- Tasks have been completed or are in progress

## Safety Boundaries

**Must NOT:**

1. Omit critical context.
2. Include unnecessary detail.
3. Skip updating the file.

## Acceptance Criteria

- Handoff includes phase, active plan, decisions, completed tasks, pending tasks, changed files, test commands, known failures, and next action.
- Handoff is sufficient for a fresh AI session to continue.

## References

- Canonical implementation: `src/commands/hf-handoff.ts`
- Agent: `context-steward`
