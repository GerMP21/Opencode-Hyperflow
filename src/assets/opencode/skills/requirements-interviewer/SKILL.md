---
name: requirements-interviewer
description: Generates blocking clarification questions and records answers as decisions
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill when requirements, specs, or acceptance criteria contain ambiguity that must be resolved before planning or implementation can proceed.

## Question Rules

- Classify every candidate question as **blocking** or **low-risk deferrable** before asking it.
- Ask only blocking questions; a question is blocking when the answer can change a spec, an acceptance criterion, the stack, the plan, or a required approval.
- Limit each round to seven questions.
- State in each question what it blocks, naming the affected `SPEC-*`, `PLAN-*`, or approval.
- Ask one unknown per question; do not bundle independent decisions.
- Do not ask for facts the repository, specs, or decisions already answer.
- Offer concrete answer options when the question space is small.
- Record each answer as a decision with `hf_resolve_question`, which writes `DEC-*` and links it to the resolved question.
- Defer a question only when it is low risk; record it as `deferred` with its risk classification and reason.
- Never defer a question that blocks specifications, stack selection, or a required approval.
- Do not invent answers; unresolved blocking questions remain `unresolved`.

## Artifacts

- Questions: `.hyperflow/questions/Q-*.md` with `status`, `blocks`, and `reason`.
- Decisions: `.hyperflow/decisions/DEC-*.md` created through `hf_resolve_question`.
- Round summary: questions asked, blocking count, deferred count, and what each unblocks.

## Quality Checklist

- Every question has a named blocker and a classification.
- No round exceeds seven questions.
- Deferrals are low risk and carry a recorded classification.
- Answered questions exist as decisions, not as chat-only statements.
- Remaining unresolved questions explain why planning cannot start.
