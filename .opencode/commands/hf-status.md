<!-- hyperflow-managed version=1 -->
---
description: Show current HyperFlow state, blockers, gates, and next action
agent: hyper-conductor
---

Report the current HyperFlow workflow status without making changes.

Steps:
1. Use `hf_read_state` to read `.hyperflow/state.json`. If it returns null, report that HyperFlow is not initialized and recommend `/hf-init`.
2. Use available read/status tools for tasks, plan, test map, and quality reports when relevant.
3. If stack status is unknown, use `hf_detect_stack` once and report whether `/hf_prompt_for_stack` information is needed; do not update state in this command.
4. Identify blockers: unresolved questions, missing approvals, missing active plan, blocked tasks, failing gates, unknown stack, or missing test map.
5. Recommend exactly one next command based on the earliest blocking workflow step.

Expected output:
- Phase, stack status, active plan ID, current task ID.
- Task counts if tasks exist: pending, in progress, blocked, completed.
- Gate summary if verification evidence exists.
- Blockers and one recommended next command.

Safety constraints:
- This command is read-only; do not write state or artifacts.
- Do not recommend implementation before specs, plan, tasks, and test map are ready.
- Keep output concise and avoid dumping full artifact contents.
