<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-bugfix

## Purpose

Start a regression-first bugfix workflow.

## Inputs

```text
Bug report, failing behavior, reproduction notes, or issue description.
```

## Preconditions

- Bug report is provided
- Repository has existing code

## Actions

1. Convert bug report into expected behavior.
2. Create atomic bug specs.
3. Create reproduction questions if needed.
4. Generate regression test expectations.
5. Identify likely affected files.
6. Update task graph with bugfix task.
7. Require failing regression test before implementation.

## Outputs

```text
.hyperflow/specs/SPEC-BUG-*.md
.hyperflow/questions/Q-*.md
.hyperflow/tasks.json
```

## Safety Boundaries

**Must NOT:**

1. Skip regression test generation.
2. Proceed without confirming test catches the bug.
3. Skip ablation verification.

## Acceptance Criteria

- Bugfix workflow generates a regression test before patching.
- Bugfix task links to the bug spec.
- Ablation must confirm tests catch the repaired behavior.

## References

- Canonical implementation: `src/commands/hf-bugfix.ts`
- Agent: `build-engineer`
