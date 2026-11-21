---
name: bdd-test-writer
description: Implements BDD step definitions that validate user-observable behavior
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill to implement and run the step definitions behind Gherkin scenarios without leaking business logic into the glue layer.

## Step Definition Rules

- Implement steps so they validate user-observable behavior through public entry points.
- Reuse existing test utilities, fixtures, and factories; do not duplicate setup code.
- Keep business logic in production code, not in step definitions.
- Map each step to one action or one assertion; do not chain unrelated operations.
- Keep state per scenario; never share mutable state across scenarios.
- Avoid fixed sleeps and order dependence; wait on observable conditions.
- Make failures report the step, the expected result, and the actual result.
- Keep step text and step definitions in sync; delete unused steps.
- Do not weaken a failing assertion to make a scenario pass.

## Test Map and Evidence

- Record the BDD framework and command in `.hyperflow/test-map.json`.
- Write scenarios with `hf_write_bdd` and run them with `hf_run_bdd`.
- Store run evidence under `.hyperflow/verification/` and report passed, scenarios, failures, and summary.
- When the optional browser end-to-end suite is configured, run its configured command and record duration and evidence with the other test kinds.
- Report an unconfigured browser suite as setup-required; it must not fail the project or block release.
- Report a failing configured browser suite as a failed gate; never reclassify it as setup-required or skipped.
- Record a missing framework or driver as a missing dependency requiring approval; never install it.

## Multi-Repository Rules

- Run a suite in the repository that owns it and attribute evidence to that repository.
- Do not mix evidence from different repositories into one unattributed result.

## Quality Checklist

- Every scenario has a matching step definition.
- Step definitions contain no business rules.
- Scenarios pass in isolation and in random order.
- Failures are actionable and name the step.
- Evidence is stored and referenced by the quality report.
- Browser results are reported with the correct gate status.
