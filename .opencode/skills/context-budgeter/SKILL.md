<!-- hyperflow-managed version=1 -->
---
name: context-budgeter
description: Selects the minimum useful context for a task or handoff
---

## Purpose

Use this skill to keep prompts compact while preserving enough information to act correctly.

## Selection Rules

- Prefer relevant atomic specs over all specs.
- Prefer active plan sections over all plans.
- Prefer diffs over full files.
- Prefer failure summaries over raw logs.
- Prefer task-specific files over the whole repository.
- Prefer current decisions over superseded discussion.
- Prefer indexes and IDs over copied long documents.

## Context Pack Structure

Build context packs with:

1. Current phase and task.
2. Relevant spec IDs and acceptance criteria.
3. Required decisions and unresolved questions.
4. Active plan excerpt.
5. Changed files or target files.
6. Focused failure summary if applicable.
7. Commands already run and results.
8. One next action.

## Exclusion Rules

Exclude unrelated specs, stale plan versions, raw conversation history, full logs, generated output noise, and files not needed for the active task.

## Quality Checklist

- A new agent can perform the next action from the context pack alone.
- The pack does not include unrelated history.
- Every included item affects the current task, blocker, or next verification step.
