<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-verify

## Purpose

Run full quality gates.

## Preconditions

- Implementation exists
- Test strategy configured

## Actions

1. Run lint.
2. Run typecheck.
3. Run unit tests.
4. Run integration tests.
5. Run BDD tests if configured.
6. Run coverage.
7. Run fuzz/property smoke tests.
8. Run ablation checks.
9. Run security review.
10. Run spec drift detection.
11. Run behavior drift detection for refactors.
12. Write quality report.

## Outputs

```text
.hyperflow/quality-report.json
.hyperflow/verification/*
```

## Safety Boundaries

**Must NOT:**

1. Skip required gates.
2. Report false positives without context.
3. Hide failing results.

## Acceptance Criteria

- Required gates are marked pass/fail.
- User-facing output is compressed and actionable.

## References

- Canonical implementation: `src/commands/hf-verify.ts`
- Agent: `review-sentinel`
