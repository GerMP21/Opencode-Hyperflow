<!-- hyperflow-managed version=1 -->
---
name: acceptance-criteria-writer
description: Produces verifiable acceptance criteria in Given/When/Then, EARS, and measurable checklist formats
---

## Purpose

Use this skill to convert requirements into acceptance criteria that can be verified by tests, review, or explicit inspection.

## Supported Formats

### Given/When/Then

Use for user journeys and user-observable behavior:

```text
Given [initial context]
When [actor action or event]
Then [observable result]
```

### EARS-Style Requirements

Use for precise system obligations:

```text
WHEN [trigger], THE SYSTEM SHALL [required response].
WHILE [state], THE SYSTEM SHALL [required behavior].
IF [invalid condition], THEN THE SYSTEM SHALL [required response].
WHERE [feature is enabled], THE SYSTEM SHALL [required behavior].
```

### Measurable Checklists

Use for constraints and non-functional requirements:

```text
- [ ] Metric, threshold, condition, and evidence source are defined.
```

## Instructions

- Make every criterion pass/fail.
- Include expected empty states, invalid input, permission boundaries, race conditions, and external service failures when relevant.
- Avoid implementation language such as component names, database tables, private functions, or libraries.
- Use one behavior per criterion.
- Link criteria to requirement or spec IDs when available.
- Include negative cases, not only happy paths.

## Quality Checklist

- A tester can verify each criterion without guessing expected behavior.
- Each criterion has a clear actor, trigger, condition, and observable result.
- Criteria do not prescribe how to implement the behavior.
- Non-functional criteria include measurable thresholds or explicit evidence.
