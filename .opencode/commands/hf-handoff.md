<!-- hyperflow-managed version=1 -->
---
description: Generate a compact handoff summary for continuing HyperFlow work
agent: context-steward
---

Create a handoff artifact that lets another session continue without rereading the whole project.

Steps:
1. Use `hf_read_state` to capture phase, stack, active plan, current task, approvals, gates, and metrics.
2. Use `hf_compact_context` to summarize specs, questions, decisions, plan, tasks, recent verification, and important files within a compact token budget.
3. Use `hf_handoff` to write `.hyperflow/handoff.md` or the requested output format.
4. Include unresolved blockers, required approvals, failing gates, and the next safest command.
5. Use `hf_write_state` with `phase: HANDOFF_READY` after the handoff is written.

Expected output:
- Handoff file path.
- Current phase and next action.
- Summary of completed work, open blockers, active plan/task, and verification status.
- Any context intentionally omitted due to budget.

Safety constraints:
- Do not include secrets, credentials, or private tokens in the handoff.
- Do not mark blockers resolved unless a decision artifact exists.
- Do not fabricate status for tests or quality gates; use recorded evidence only.
