<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-ablate

## Purpose

Run ablation/mutation checks.

## Inputs

```text
Optional: target behavior to ablate
```

## Preconditions

- Tests exist for target behavior
- Code is version controlled

## Actions

1. Select critical behavior.
2. Apply temporary mutation or removal.
3. Run targeted tests.
4. Confirm tests fail as expected.
5. Restore code.
6. Report sensitivity.

## Safety Boundaries

**Must NOT:**

1. Leave mutations in place.
2. Skip restoring original code.
3. Ablate without tests.

## Acceptance Criteria

- Code is restored after ablation.
- Tests must fail when critical behavior is removed.
- If tests pass after ablation, quality report marks weak test sensitivity.

## References

- Canonical implementation: `src/commands/hf-ablate.ts`
- Agent: `ablation-analyst`
- Tool: `src/tools/hf_run_ablation.ts`
