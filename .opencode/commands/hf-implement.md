<!-- hyperflow-managed version=1 -->
---
description: Implement one task with strict TDD and verification evidence
agent: build-engineer
---

Implement the task requested by `$1`, or the next ready task if `$1` is omitted.

Steps:
1. Use `hf_read_state` to confirm the workflow has tasks and a test strategy.
2. Use `hf_next_task` to select or validate the requested task. Stop if the task is blocked or dependencies are incomplete.
3. Use `hf_generate_test_command` to identify the smallest relevant test command for the task.
4. Follow TDD strictly: write or update a failing test first, run it, then implement the minimal code needed, then refactor.
5. Use `hf_run_tests` for the focused test command. If logs are long, use `hf_parse_failures` to summarize failures before repairing.
6. Use `hf_implement_task` to record implementation status and enforce the repair cap.
7. Run related lint/typecheck/test commands when applicable and report evidence.
8. Use `hf_write_state` with `phase: IMPLEMENTING` during work and `phase: IMPLEMENTED` when the selected task passes.

Expected output:
- Task ID, title, and files changed.
- RED/GREEN/REFACTOR evidence with commands and pass/fail results.
- Any remaining blockers or repair attempts used.
- Next ready task or instruction to run `/hf-verify` when all tasks are done.

Safety constraints:
- Do not skip the failing-test step unless the task is explicitly non-code documentation/scaffolding.
- Do not exceed three repair attempts for the same failure mode.
- Do not broaden scope beyond the selected task.
