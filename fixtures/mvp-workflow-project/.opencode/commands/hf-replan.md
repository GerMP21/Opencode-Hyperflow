<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-replan

## Purpose

Regenerate the plan when the user is not satisfied.

## Inputs

```text
User feedback, constraints, stack changes, architecture preferences, rejected approach, or optimization target.
```

## Preconditions

- Active plan exists
- User provides feedback

## Actions

1. Save feedback as atomic decision.
2. Read current active plan.
3. Generate new plan version.
4. Compare old and new plan.
5. Ask user whether to activate new plan.
6. Update `.hyperflow/active-plan.md` if approved.

## Outputs

```text
.hyperflow/decisions/DEC-*.md
.hyperflow/plans/PLAN-*.md
.hyperflow/active-plan.md
```

## Safety Boundaries

**Must NOT:**

1. Overwrite previous plan versions.
2. Activate new plan without user approval.
3. Lose feedback context.

## Acceptance Criteria

- Previous plans are preserved.
- Re-planning feedback is stored as a decision.
- New plan version clearly explains what changed.

## References

- Canonical implementation: `src/commands/hf-replan.ts`
- Agent: `planning-master`
