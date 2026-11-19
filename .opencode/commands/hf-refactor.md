<!-- hyperflow-managed version=1 -->
---
description: Execute behavior-preserving refactor with characterization tests
agent: hyper-conductor
---

Execute a safe refactoring workflow with behavior preservation guarantees.

Steps:
1. Identify refactoring target and goal
2. Write characterization tests capturing current behavior:
   - Test existing behavior before changes
   - Document current outputs for inputs
3. Run tests to establish baseline
4. Perform refactoring:
   - Make structural improvements
   - Keep behavior identical
   - Run tests frequently
5. Verify:
   - All characterization tests pass
   - No behavior changes introduced
   - Code quality improved
6. Document changes

Refactoring types:
- Extract function/class
- Rename for clarity
- Simplify conditionals
- Remove duplication
- Improve interfaces

Safety:
- Characterization tests prevent behavior changes
- Frequent test runs catch issues early
- Minimal change batches

After refactoring, run /hf-verify to confirm quality.
