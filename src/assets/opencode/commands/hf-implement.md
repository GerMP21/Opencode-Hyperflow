---
description: Implement one task with strict TDD and verification evidence
agent: build-engineer
version: 1.0.0
status: released
---

Implement the task requested by `$1`, or the next ready task if `$1` is omitted. The action is selected by the first positional token: `begin` (default), `attempt`, or `complete`; a task id may follow it. The same words elsewhere in the prose do not change the action.

Steps:
1. Use `hf_read_state` to confirm the workflow has tasks and a test strategy.
2. Use `hf_next_task` to select or validate the requested task. Stop if the task is blocked or dependencies are incomplete.
3. Use `hf_generate_test_command` to identify the smallest relevant test command for the task.
4. Write or update the failing test that expresses the task, then call `hf_begin_task`. It runs the targeted test and refuses to start if it already passes — implementation starts from red. Stop and report if it refuses.
5. Implement the minimal change, then call `hf_record_attempt` with the files you changed. If logs are long, use `hf_parse_failures` to summarize failures before repairing. After three failed attempts the task is blocked; stop and report instead of trying again.
6. When an attempt is green, refactor if needed, then call `hf_complete_task` (pass the related suite as `relatedCommand` when there is one). It records the evidence and moves the workflow forward through the kernel.
7. Run related lint/typecheck commands when applicable and report evidence.
8. Never set the workflow phase yourself: the lifecycle tools request every transition from the kernel, and `hf_write_state` refuses a phase.

Expected output:
- Task ID, title, and files changed.
- RED/GREEN/REFACTOR evidence with commands and pass/fail results.
- Any remaining blockers or repair attempts used.
- Next ready task or instruction to run `/hf-verify` when all tasks are done.

Safety constraints:
- Do not skip the failing-test step unless the task is explicitly non-code documentation/scaffolding.
- Do not exceed three repair attempts for the same failure mode.
- Do not broaden scope beyond the selected task.
