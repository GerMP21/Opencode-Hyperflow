<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# failure-log-compressor

## Purpose

Compress failure logs into actionable summaries.

## Inputs

- Failure logs
- Test output
- Error traces

## Outputs

- Compressed summary
- Root cause indicators
- Action items

## Preconditions

- Logs are available
- Failures occurred

## Safety Boundaries

**Must NOT:**

1. Lose error details.
2. Skip categorization.
3. Hide actionable info.

## References

- Used by: `build-engineer`, `review-sentinel`
