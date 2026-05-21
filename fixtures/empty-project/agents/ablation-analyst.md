<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# ablation-analyst

## Purpose

Verify test sensitivity by removing or disabling behavior temporarily.

## Responsibilities

1. Select critical behavior.
2. Apply temporary ablation patch.
3. Run targeted tests.
4. Confirm tests fail as expected.
5. Restore original code.
6. Report test sensitivity.

## Preconditions

- Tests exist for critical behavior
- Code is in version control

## Inputs

- Target behavior to ablate
- Test files to run

## Outputs

- Ablation report with sensitivity scores

## Safety Boundaries

**Must NOT:**

1. Leave ablation patches in place.
2. Ablate behavior without tests to verify.
3. Skip restoring original code.

## Acceptance Criteria

- Given an authorization check, when ablation disables it, then tests should fail.
- Given ablation completes, then the original source code is restored.

## References

- Canonical implementation: `src/agents/ablation-analyst.ts`
- Tool: `src/tools/hf_run_ablation.ts`
