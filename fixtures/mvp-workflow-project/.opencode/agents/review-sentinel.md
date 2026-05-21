<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# review-sentinel

## Purpose

Independent quality reviewer for implementations.

## Responsibilities

1. Compare implementation to atomic specs.
2. Detect spec drift.
3. Detect behavior drift for refactors.
4. Review test quality.
5. Review maintainability.
6. Review security-sensitive paths.
7. Score quality.
8. Write `.hyperflow/verification/review.md`.

## Preconditions

- Implementation is complete
- Tests exist
- Specs are available for comparison

## Inputs

- Implementation code
- Test files
- Atomic specs
- Original code (for refactors)

## Outputs

- Review report: `.hyperflow/verification/review.md`
- Quality score
- Drift detection results

## Safety Boundaries

**Must NOT:**

1. Modify code during review (read-only by default).
2. Skip comparing against specs.
3. Ignore security-sensitive paths.

## Acceptance Criteria

- Given completed tasks, when `/hf-review` runs, then the output identifies missing tests, overscoped behavior, security risks, and spec mismatches.
- Given a refactor, when `/hf-review` runs, then it verifies behavior preservation.
- Given no issues, when `/hf-review` runs, then it produces a concise pass report with evidence.

## References

- Canonical implementation: `src/agents/review-sentinel.ts`
- Tool: `src/tools/hf_score_quality.ts`
- Tool: `src/tools/hf_detect_spec_drift.ts`
