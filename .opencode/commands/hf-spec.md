<!-- hyperflow-managed version=1 -->
---
description: Create atomic specs from freeform requirements when no PRD exists
agent: spec-architect
---

Turn the user's freeform requirement (`$ARGUMENTS`) into atomic HyperFlow specifications.

Steps:
1. Use `hf_read_state` to confirm HyperFlow is initialized. If not initialized, tell the user to run `/hf-init` first and stop.
2. Use `hf_detect_stack` to understand the existing or intended project stack. If detection is unknown and no user stack details are available, use `hf_prompt_for_stack` only after the user provides the missing stack fields.
3. Extract concrete behaviors, users, constraints, non-goals, risks, and acceptance criteria from `$ARGUMENTS`.
4. Use `hf_write_atomic_spec` once per independently testable behavior. Keep each spec small and give it explicit acceptance criteria and edge cases.
5. Use `hf_write_atomic_question` for each blocking ambiguity instead of guessing.
6. Use `hf_write_atomic_decision` for explicit choices already made by the user.
7. Use `hf_validate_specs` and then `hf_write_state` with `phase: SPEC_DRAFTED` if specs were written.

Expected output:
- List of created spec IDs with one-line purpose and acceptance criteria count.
- List of open question IDs, or “No blocking questions.”
- Any decisions recorded.
- Next command: `/hf-plan` if unblocked, otherwise `/hf-clarify`.

Safety constraints:
- Ask only for information that blocks an implementable spec.
- Do not collapse unrelated features into one spec.
- Do not mark specs confirmed or approved; leave approval to the user/workflow gate.
