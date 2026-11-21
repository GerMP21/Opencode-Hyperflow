---
name: regression-test-writer
description: Writes failing-first regression tests that reproduce a reported bug and link to its bug spec
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill in the bugfix workflow to author a regression test that reproduces the reported bug and is observed failing before any production code is edited.

## Red-First Rules

- Write the regression test before touching production code; the workflow withholds edit permission until the test exists.
- Run the test against unmodified code with `hf_run_tests` and confirm it fails for the reported reason, not for a setup, import, or syntax error.
- Record the failing command, the failing assertion, and the observed output against the bug spec ID; a test that passes on unmodified code is not a regression test.
- Do not edit production code in the same step as the failing run; the observed failure is the precondition for the fix.
- After the fix, re-run the same test and confirm it passes without weakening its assertions.

## Test Requirements

- Assert the corrected behavior, not the current broken behavior.
- Keep the regression test focused on the single reported symptom; split unrelated observations into their own tests.
- Include the bug spec ID in the test file or test name so the link is checkable from spec to test and back.
- Use one Arrange/Act/Assert block per test and avoid depending on the fix's internal structure.
- Reuse existing fixtures and helpers rather than adding ad-hoc setup for this one test.
- If the bug is reachable through several entry points, add one test per entry point sharing a single helper.

## Output

- Test file in the location named by `.hyperflow/test-map.json` for the project's unit or integration suite.
- Bug spec `SPEC-*` of type `bugfix` referenced by the test and by the fix task.
- Failing-run evidence under `.hyperflow/verification/`, referenced from the fix task's verification notes.

## Quality Checklist

- The test fails on unmodified code for the reported reason.
- The test passes after the fix with no assertion changes.
- The test names the bug spec ID, and the fix task names the same ID.
- Reverting the fix makes the test fail again.
- No production file was modified before the failing run was observed.
