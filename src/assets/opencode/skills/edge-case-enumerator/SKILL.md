---
name: edge-case-enumerator
description: Enumerates concrete failure modes and boundary conditions for each spec
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill to find the failure modes a spec, interface, or workflow must handle before acceptance criteria and tests are written.

## Required Categories

Cover each category or mark it not applicable with a reason:

- Invalid input.
- Empty state.
- Permission boundary.
- Race condition.
- External service failure.
- Network failure.
- Concurrency.
- Idempotency.
- Time and date issues.
- Localization.
- Migration.

## Enumeration Rules

- Enumerate per atomic spec, not per feature area.
- State the concrete trigger, the affected actor or system, and the expected behavior for each case.
- Link each case to its spec ID and the acceptance criterion it exercises.
- Include at least one negative and one boundary case for every input that accepts user or external data.
- Cover retries and repeated delivery when an operation can be invoked more than once.
- Cover clock boundaries, time zones, and daylight-saving transitions when behavior depends on time.
- Cover partial failure and recovery when more than one store or service participates.
- Mark a category not applicable only with an explicit reason; silent omission is not allowed.
- Do not invent product behavior; raise an open question through requirements-interviewer when the expected response is undefined.
- Attach the results to the spec `edge_cases` field via `hf_write_atomic_spec` or the spec update path.

## Output Format

For each case record: category, spec ID, trigger, expected behavior, test level, and related acceptance criterion.

## Quality Checklist

- Every atomic spec has edge cases or a documented reason for none.
- Cases describe observable behavior, not implementation defects.
- Duplicate or overlapping cases are merged.
- Undefined expected behavior is raised as a question, not guessed.
