---
description: Execute behavior-preserving refactor with characterization tests
agent: hyper-conductor
version: 1.0.0
status: released
---

Execute a safe refactoring workflow with behavior preservation guarantees.

Steps:
1. `/hf-refactor <goal>` records the refactor spec (`SPEC-REFACTOR-####`), the task, and the active refactor. Application-code edits are refused from this point until step 3 succeeds; test files stay writable.
2. Write characterization tests capturing current behavior, or name the existing tests that already do:
   - Test existing behavior before changes
   - Document current outputs for inputs
3. Run `/hf-refactor SPEC-REFACTOR-#### <test-path> [<test-path>...]`. HyperFlow judges the tests sufficient only when every named file exists and the run passes against the unrefactored code. Each run writes behaviour-drift evidence to `.hyperflow/verification/SPEC-REFACTOR-####-behaviour-drift.md`.
4. Perform refactoring:
   - Make structural improvements
   - Keep behavior identical
   - Run tests frequently
5. Verify:
   - All characterization tests pass
   - No behavior changes introduced; an intended change needs a `refactor-behavior-change` approval naming it
   - Code quality improved
6. Completing the refactor task ends the refactor gate.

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
