---
name: ears-spec-writer
description: Writes atomic requirements in EARS obligation form with explicit triggers and responses
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill to express each system obligation as a precise, testable EARS statement inside an atomic spec.

## EARS Patterns

Use the pattern that matches the obligation:

```text
WHEN [trigger], THE SYSTEM SHALL [response].
WHILE [state], THE SYSTEM SHALL [response].
IF [condition], THEN THE SYSTEM SHALL [response].
WHERE [feature is enabled], THE SYSTEM SHALL [response].
THE SYSTEM SHALL [response].
```

## Writing Rules

- Write one obligation per statement; split compound requirements joined by "and" or "or".
- Name the trigger, state, or condition explicitly; never rely on context from a previous statement.
- Use "THE SYSTEM SHALL" for mandatory behavior and reserve "may" for genuinely optional behavior.
- State the observable response; avoid implementation nouns such as tables, functions, or frameworks.
- Replace vague qualifiers with measurable thresholds; "fast", "secure", or "user-friendly" alone is not a requirement.
- Keep terminology consistent with the glossary and existing specs.
- Link each statement to its spec ID and a source or decision.
- Write specs with `hf_write_atomic_spec` so IDs, frontmatter, and status follow the spec schema.
- Define acceptance criteria separately; an EARS statement is intent, not a test case.
- Raise an open question when the correct response cannot be stated without guessing.

## Spec Conventions

- File: `.hyperflow/specs/SPEC-*.md`.
- Frontmatter fields: `id`, `title`, `type`, `status`, `source`, `related_questions`, `related_decisions`, `acceptance_criteria`, `edge_cases`.
- Status: `draft` until confirmed; do not mark a spec `confirmed` without user approval.

## Quality Checklist

- A reader can identify the trigger and response without surrounding prose.
- Each statement is independently verifiable.
- No statement prescribes an implementation.
- No compound or ambiguous obligation remains.
- Every spec has at least one EARS statement per behavior.
