---
name: mutation-sensitivity-checker
description: Judges whether tests detect behavior removal and reports weak sensitivity as a gate failure
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill to decide whether a passing test suite actually constrains behavior, by interpreting ablation results and coverage evidence rather than trusting pass flags.

## Interpretation Rules

- Coverage says the code executed; mutation sensitivity says the tests care about the behavior. Treat them as separate signals and never substitute one for the other.
- Evaluate each mutant individually: caught means at least one targeted test failed after the behavior was removed.
- Treat any surviving mutant as weak test sensitivity.
- Weak test sensitivity fails the `ablationSensitive` gate; do not report it as a warning or a partial pass.
- Report a behavior with no ablation evidence as unevidenced, not as sensitive.
- Never assign an assumed sensitivity score when the evidence does not exist.

## Diagnosis Rules

- For each surviving mutant, name the behavior, the mutant, and the tests that should have failed.
- Distinguish the causes: no test covers the behavior, a test covers it but asserts nothing observable, the test asserts a mock instead of the real result, or the test asserts the mutated value.
- Recommend a concrete fix per cause: add a behavior assertion, remove a mock that hides the outcome, or assert the observable contract.
- Re-run after adding assertions and confirm the mutant is now caught before clearing the gate.
- Treat a flaky or skipped targeted test as not caught, because it cannot demonstrate sensitivity.

## Evidence Rules

- Use `hf_run_ablation` for the mutant outcome and `hf_run_coverage` only as supporting context.
- Record each result with its target behavior, mode, caught status, and the gate status it produces.
- Feed the measured result into `.hyperflow/quality-report.json`; the sensitivity category must reflect this result, not an unrelated pass flag.
- Keep the restoration verification attached to the same evidence record.

## Output

- A sensitivity report listing each behavior, mutant, caught or not-caught, and the failing tests.
- A gate verdict: pass only when every mutant was caught and evidence exists.

## Quality Checklist

- Every surviving mutant is reported as weak test sensitivity and fails the gate.
- Unevidenced behaviors are reported as unevidenced.
- Coverage numbers are not used to justify sensitivity.
- Each recommended fix names the assertion that is missing.
- The quality report's sensitivity category traces to this evidence.
