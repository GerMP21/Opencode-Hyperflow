<!-- hyperflow-managed version=1 -->
---
name: handoff-writer
description: Writes compact continuation state for future HyperFlow sessions
---

## Purpose

Use this skill to create or update a handoff that lets a future session continue without prior conversation context.

## When To Update

Update after:

- Every phase.
- Every completed task.
- Every blocker.
- Before context exhaustion.

## Required Handoff Contents

Include:

1. **Phase**: current HyperFlow phase.
2. **Active plan**: plan version, status, and relevant excerpt.
3. **Decisions**: relevant accepted decisions and consequences.
4. **Completed tasks**: task IDs, outcomes, and evidence.
5. **Pending tasks**: next ready work and dependencies.
6. **Changed files**: paths and reason for change.
7. **Test commands**: commands run and results.
8. **Known failures**: compressed failure summaries.
9. **Next action**: one concrete continuation step.

## Writing Rules

- Be compact but complete enough for continuation.
- Prefer IDs and links over copying entire specs or plans.
- Separate facts from recommendations.
- Include blockers and unresolved questions prominently.
- Do not include unrelated conversation history.
- Update existing handoff state instead of appending duplicate stale sections.

## Quality Checklist

- A new session can identify exactly what to do next.
- Verification status is backed by command names and results.
- Changed files and decisions are traceable to tasks or specs.
- Known failures include actionable next steps.
