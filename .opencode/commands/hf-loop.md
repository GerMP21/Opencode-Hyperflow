<!-- hyperflow-managed version=1 -->
---
description: Implement ready tasks continuously until complete, blocked, or interrupted
agent: hyper-conductor
---

Run the HyperFlow implementation loop across ready tasks with strict stopping conditions.

Steps:
1. Use `hf_read_state` to confirm tasks and test strategy exist. If not, recommend `/hf-tasks` or `/hf-testmap` and stop.
2. Use `hf_write_state` with `phase: IMPLEMENTING` before starting the loop.
3. Repeat until no ready tasks remain:
   - Use `hf_next_task` to select the next dependency-ready task.
   - Delegate or perform the `/hf-implement <TASK-ID>` workflow for that task.
   - Use `hf_run_tests` for focused verification and `hf_parse_failures` for long failure logs.
   - Stop immediately if the task is blocked, repair cap is reached, required approval is missing, or tests cannot be made green.
4. When all tasks pass, use `hf_write_state` with `phase: IMPLEMENTED`.
5. Summarize progress after every task and at loop exit.

Expected output:
- Tasks completed in this loop with test evidence.
- Remaining ready/blocked/pending task counts.
- Reason the loop stopped.
- Next command: `/hf-verify` if all tasks completed, otherwise the command needed to unblock work.

Safety constraints:
- Do not run indefinitely; honor repair caps and user interruption.
- Do not skip TDD for implementation tasks.
- Do not continue past failing verification or unresolved approvals.
