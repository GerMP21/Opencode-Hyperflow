<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-refactor

## Purpose

Start a behavior-preserving refactor workflow.

## Inputs

```text
Refactor goal, target module, constraints, and non-goals.
```

## Preconditions

- Target module exists
- Refactor goal is specified

## Actions

1. Create atomic refactor specs.
2. Mark behavior change as forbidden unless approved.
3. Check existing test coverage.
4. Generate characterization tests if needed.
5. Create refactor task graph.
6. Apply minimal diffs.
7. Run behavior drift detection.

## Outputs

```text
.hyperflow/specs/SPEC-REFACTOR-*.md
.hyperflow/tasks.json
.hyperflow/verification/behavior-drift.md
```

## Safety Boundaries

**Must NOT:**

1. Change behavior without explicit approval.
2. Skip characterization tests.
3. Proceed without drift detection.

## Acceptance Criteria

- Refactor workflow creates or confirms characterization tests before code changes.
- Behavior drift must be zero unless explicitly approved.

## References

- Canonical implementation: `src/commands/hf-refactor.ts`
- Agent: `build-engineer`
- Tool: `src/tools/hf_detect_behavior_drift.ts`
