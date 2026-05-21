<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-reset

## Purpose

Reset workflow state.

## Inputs

```text
Modes:
- soft: clear transient logs (default)
- task: reset current task only
- full: reset everything (requires explicit approval)
```

## Preconditions

- Repository has been initialized

## Safety Boundaries

**Must NOT:**

1. Reset without confirmation for destructive modes.
2. Lose atomic specs or decisions.
3. Skip creating backup.

## Acceptance Criteria

- Soft reset clears transient logs.
- Task reset resets current task only.
- Full reset requires explicit approval.

## References

- Canonical implementation: `src/commands/hf-reset.ts`
