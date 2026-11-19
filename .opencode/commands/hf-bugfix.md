<!-- hyperflow-managed version=1 -->
---
description: Execute bugfix workflow with regression-first safety
agent: hyper-conductor
---

Execute a safe bugfix workflow with regression test priority.

Steps:
1. Identify the bug and affected areas
2. Write a regression test that reproduces the bug (should fail)
3. Run tests to confirm regression test fails
4. Fix the bug with minimal changes
5. Run tests to confirm:
   - Regression test now passes
   - No existing tests broken
6. Document the fix

Safety measures:
- Regression test first (prevents reintroduction)
- Minimal changes (reduces risk)
- Full test suite verification
- Automatic evidence logging

Use this for production bugfixes to ensure safety.

After bugfix, verify with /hf-verify if needed.
