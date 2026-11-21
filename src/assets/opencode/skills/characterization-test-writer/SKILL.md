---
name: characterization-test-writer
description: Captures current intended behavior in tests that gate the refactor workflow
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill in the refactor workflow to record the behavior a refactor must preserve, and to judge whether existing tests are sufficient before production code is edited.

## Characterization-First Rules

- Assess the target's existing tests first; when they already capture the behavior, record that confirmation and do not duplicate them.
- Do not edit production code until characterization tests exist and are judged sufficient.
- Run the new tests against unmodified code with `hf_run_tests` and confirm they pass; a characterization test documents what the code does now, so it must be green before the refactor.
- Freeze the observable contract: public functions, HTTP responses, exit codes, persisted records, emitted events, and error messages.
- Exclude accidental details such as private helper call order, log formatting, and internal data structures unless they are part of the contract.
- When current behavior looks wrong, record it as observed behavior plus a question; do not silently correct it in the test.

## Sufficiency Rules

- Cover every behavior the refactor plan names, plus the error and boundary paths it can reach.
- Name the behaviors to be compared after the refactor so `hf_detect_behavior_drift` has an explicit set.
- State which behaviors were intentionally left uncharacterized and why.
- Prefer behavior-level assertions over whole-output snapshots that hide what changed.
- If a behavior cannot be tested without changing production code, stop and report it as a blocker instead of refactoring blind.

## Output

- Test files in the suite locations named by `.hyperflow/test-map.json`.
- A behavior list attached to the refactor plan, one entry per characterized behavior.
- Drift evidence from `hf_detect_behavior_drift` recording compared behaviors and the zero-drift expectation.

## Quality Checklist

- Characterization tests exist and pass before the first production edit.
- Every planned behavior appears in the compared set.
- No test asserts a private implementation detail as contract.
- Sufficiency judgement is recorded, not implied.
- Behavior drift is zero at completion, or every difference is reported as a change.
