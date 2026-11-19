<!-- hyperflow-managed version=1 -->
---
description: Select and implement the next ready task
agent: hyper-conductor
---

Select the next ready task and prepare for implementation.

Steps:
1. Use hf_next_task to select highest-priority unblocked task
2. Report task details:
   - Task ID
   - Title and description
   - Related specifications
   - Acceptance criteria
   - Dependencies (should all be done)
3. Suggest implementation approach

If no ready tasks:
- Report if all tasks are complete (proceed to /hf-verify)
- Report if tasks are blocked (run /hf-clarify to unblock)

Next steps:
- Implement task: Run /hf-implement [task-id]
- Or view status: Run /hf-status
