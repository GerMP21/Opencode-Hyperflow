<!-- hyperflow-managed version=1 -->
---
name: tdd-red-green-refactor
description: Enforces the full TDD loop from failing test through passing refactor
---

## Purpose

Use this skill when implementing behavior from a spec with Test-Driven Development discipline.

## Required Loop

1. **Write failing test**: Add the smallest test that expresses the next required behavior.
2. **Confirm failure**: Run the test and verify it fails for the expected reason.
3. **Write minimal code**: Implement only enough production code to pass the failing test.
4. **Confirm pass**: Run the test and verify it passes.
5. **Refactor**: Improve structure, names, duplication, or readability without changing behavior.
6. **Confirm pass again**: Rerun tests after refactoring.

## Rules

- Do not write production behavior before a failing test exists.
- Do not skip failure confirmation.
- Do not broaden implementation beyond the active test and spec.
- Do not refactor while tests are red.
- Keep each loop small; add the next behavior with the next test.
- Link tests to spec IDs or acceptance criteria when possible.

## Reporting Format

Report the loop evidence:

```text
RED: command, expected failure, observed failure
GREEN: command, passing result
REFACTOR: files changed, reason, command, passing result
```

## Quality Checklist

- Failure proves the behavior was missing or incorrect.
- Minimal code satisfies only the active requirement.
- Refactor does not change observable behavior.
- Final test run passes after refactoring.
