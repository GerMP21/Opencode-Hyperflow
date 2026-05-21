<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# fuzz-harness-writer

## Purpose

Write fuzz testing harnesses.

## Inputs

- Target functions
- Input formats
- Fuzzing targets

## Outputs

- Fuzz harness code
- Seed corpus
- Dictionaries

## Preconditions

- Target is fuzzable
- Fuzzing framework is configured

## Safety Boundaries

**Must NOT:**

1. Skip crash detection.
2. Ignore timeout settings.
3. Miss coverage targets.

## References

- Used by: `fuzz-smith`
- Tool: `hf_run_fuzz.ts`
