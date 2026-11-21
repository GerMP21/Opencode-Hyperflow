---
name: gherkin-writer
description: Writes independent Gherkin scenarios for user-facing behavior
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill to turn confirmed specs and acceptance criteria into Gherkin feature scenarios that describe observable behavior.

## Scenario Rules

- Write only for user-facing or externally observable behavior.
- Use one `Feature` per coherent capability and keep it tied to a spec ID.
- Use `Background` only for steps shared by every scenario in the feature.
- Write one `When` per scenario; split scenarios that perform several actions.
- State preconditions in `Given`, the action in `When`, and observable outcomes in `Then`.
- Use `Scenario Outline` with `Examples` for the same rule over several inputs.
- Keep scenarios independent; no scenario may depend on another's state or order.
- Use domain language; do not mention selectors, endpoints, tables, functions, or frameworks.
- Cover the happy path, at least one negative case, and the boundary cases from edge-case-enumerator.
- Do not assert internal state that a user or external client cannot observe.
- Tag scenarios with their spec ID so coverage is traceable.

## Generation and Evidence

- Generate feature files with `hf_write_bdd`, passing the spec ID and detected framework.
- Store BDD evidence under `.hyperflow/verification/`; reference it from the quality report.
- When a scenario genuinely requires a real browser, state that need on the scenario so the test map's optional browser end-to-end slot can be configured; never assume the slot exists.
- Run generated scenarios with `hf_run_bdd` and record passed, failed, and skipped counts.
- Do not invent a framework or install one; record a missing framework as requiring approval.

## Feature Template

```gherkin
@SPEC-0001
Feature: [capability]
  Scenario: [behavior under condition]
    Given [precondition]
    When [single action]
    Then [observable outcome]
```

## Quality Checklist

- Every scenario maps to a spec or acceptance criterion.
- Scenarios run in any order and in isolation.
- Steps contain no implementation detail.
- Negative and boundary cases are present.
- The feature file parses and runs under the configured framework.
