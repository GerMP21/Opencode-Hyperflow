<!-- hyperflow-managed version=1 -->
---
description: Slice the active plan into an atomic task dependency graph
agent: task-slicer
---

Generate `.hyperflow/tasks.json` from the active implementation plan.

Steps:
1. Use `hf_read_state` to confirm there is an active plan and the workflow is ready for task slicing.
2. Use `hf_validate_plan` to ensure the active plan still covers the specs and has no blocking questions.
3. Use `hf_write_tasks` to create small tasks with IDs, dependencies, expected tests, risk, files likely touched, and acceptance criteria.
4. Ensure every task is independently verifiable and maps back to spec IDs and decision IDs.
5. Identify ready tasks, blocked tasks, critical path, and parallelizable groups.
6. Use `hf_write_state` with `phase: TASKS_READY`.

Expected output:
- Total task count, ready count, blocked count, and high-risk count.
- First ready task ID and why it is safe to start.
- Parallelization opportunities and critical path summary.
- Next command: `/hf-testmap` before implementation.

Safety constraints:
- Do not create vague “implement feature” tasks; every task needs acceptance criteria and expected tests.
- Do not mark tasks completed during slicing.
- Do not ignore dependencies that affect data, API contracts, migrations, or security.
