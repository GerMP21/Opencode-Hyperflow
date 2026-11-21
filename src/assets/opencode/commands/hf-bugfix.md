---
description: Execute bugfix workflow with regression-first safety
agent: hyper-conductor
version: 1.0.0
status: released
---

Execute a safe bugfix workflow with regression test priority.

Steps:
1. `/hf-bugfix <description>` records the bug spec (`SPEC-BUG-####`), the fix task, and the active bugfix. Application-code edits are refused from this point until step 3 succeeds; test files stay writable.
2. Write a regression test that reproduces the bug. Its path must name the bug spec identifier, e.g. `tests/regression/SPEC-BUG-0001.test.ts`.
3. Run `/hf-bugfix SPEC-BUG-#### <test-path>`. HyperFlow runs the test itself against the unmodified code:
   - it fails → the failure is recorded against the bug and the fix task becomes editable;
   - it passes → the reported behavior was not reproduced and edits stay withheld;
   - the path does not name the bug spec → the test is rejected as untraceable.
4. Fix the bug with minimal changes through the task lifecycle (`hf_begin_task`, `hf_record_attempt`, `hf_complete_task`); three failed repairs block the task.
5. Run tests to confirm:
   - Regression test now passes
   - No existing tests broken
6. Completing the fix task ends the bugfix gate.

Safety measures:
- Regression test first (prevents reintroduction)
- Minimal changes (reduces risk)
- Full test suite verification
- Automatic evidence logging

Use this for production bugfixes to ensure safety.

After bugfix, verify with /hf-verify if needed.
