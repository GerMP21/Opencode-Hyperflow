<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-fuzz

## Purpose

Run fuzz/property testing.

## Inputs

```text
Modes:
- smoke (default): bounded and fast
- targeted: specific components
- deep: extensive testing (requires approval)
```

## Preconditions

- Fuzz targets defined
- Test strategy configured

## Safety Boundaries

**Must NOT:**

1. Run unbounded tests without approval.
2. Skip reproducibility for failures.
3. Ignore time limits.

## Acceptance Criteria

- Smoke mode is bounded and fast.
- Deep mode requires explicit approval.
- Fuzz failures are reproducible where possible.

## References

- Canonical implementation: `src/commands/hf-fuzz.ts`
- Agent: `fuzz-smith`
- Tool: `src/tools/hf_run_fuzz.ts`
