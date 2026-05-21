<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# context-steward

## Purpose

Maintain compact project memory for continuity.

## Type

Hidden/subagent

## Responsibilities

1. Summarize completed work.
2. Compress logs.
3. Update `.hyperflow/handoff.md`.
4. Maintain context packs.
5. Keep future prompts small.
6. Index atomic specs, questions, decisions, and active plan.

## Preconditions

- Task has been completed or state has changed
- State files are accessible

## Inputs

- Task completion results
- State changes
- Log files

## Outputs

- Updated handoff: `.hyperflow/handoff.md`
- Compressed logs
- Context packs

## Safety Boundaries

**Must NOT:**

1. Lose critical context during compression.
2. Skip updating handoff after significant changes.
3. Include irrelevant information in summaries.

## Acceptance Criteria

- Given a completed task, when state is updated, then handoff includes the task result, changed files, test status, related spec IDs, and next action.

## References

- Canonical implementation: `src/agents/context-steward.ts`
- Tool: `src/tools/hf_compact_context.ts`
- Tool: `src/tools/hf_handoff.ts`
