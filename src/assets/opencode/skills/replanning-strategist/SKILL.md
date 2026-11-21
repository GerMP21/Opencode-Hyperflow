---
name: replanning-strategist
description: Regenerates a plan from feedback and records a plan comparison with migration steps
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill when an active plan must be replaced because of user feedback, a new constraint, a discovered risk, or changed requirements.

## Required Inputs

- The active plan and its predecessors.
- The user's dissatisfaction or the new constraint, quoted as given.
- Confirmed specs, decisions, and open questions that affect the plan.
- Recorded plan structures for both the predecessor and the new version.

## Re-planning Rules

- Preserve every earlier plan version, record the new version's predecessor, and keep the chain traversable; never edit a predecessor.
- Write the new plan with `hf_write_plan`, passing the triggering feedback so the comparison is produced in the same operation.
- Fail the re-plan if the comparison cannot be produced; leave the active plan unchanged.
- Record the triggering feedback as a decision and link it to the new plan version.
- When the new decision contradicts an accepted decision, add an explicit supersede link and mark the old decision `superseded`.
- Keep the previously active plan in force until the user explicitly confirms activation.
- Do not derive the comparison from prose; derive it from the recorded structures of both versions.

## Plan Comparison

The comparison names both plan IDs and reports every dimension, including unchanged ones:

- Changed assumptions.
- Added, removed, and changed risks.
- Spec-coverage delta, naming newly covered and no-longer-covered specs.
- Task-graph impact, naming added, removed, and re-scoped tasks.
- Migration steps from the predecessor to the new plan.

## Migration Rules

- Classify completed work as still valid, must be redone, or abandoned.
- State that no migration is required, with the reason, when no predecessor task started.
- Identify partially completed tasks and the state they resume from.

## Artifact Conventions

- Plans: `.hyperflow/plans/PLAN-*.md`; the active plan resolves to exactly one version.
- Comparison: store it with the new plan version and reference both plan IDs.
- Decisions: `.hyperflow/decisions/DEC-*.md`.

## Quality Checklist

- The comparison reports every dimension below, including unchanged ones.
- Unchanged dimensions are reported, not omitted.
- Every delta maps to a structural difference between versions.
- Completed work is classified before implementation resumes.
- The active plan changes only after explicit confirmation.
