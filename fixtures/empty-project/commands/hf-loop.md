<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-loop

## Purpose

Continue workflow until next checkpoint or blocker.

## Preconditions

- Workflow has been initialized
- State is readable

## Actions

1. Read state.
2. Determine next legal action.
3. Execute phase-specific workflow.
4. Stop at checkpoint, blocker, destructive action, dependency installation, re-planning need, or repair limit.

## Safety Boundaries

**Must NOT:**

1. Skip approvals.
2. Continue after repeated failures without reporting blocker.
3. Skip handoff updates.

## Acceptance Criteria

- Does not skip approvals.
- Does not continue after repeated failures without reporting blocker.
- Updates handoff after each major step.

## References

- Canonical implementation: `src/commands/hf-loop.ts`
- Agent: `hyper-conductor`
