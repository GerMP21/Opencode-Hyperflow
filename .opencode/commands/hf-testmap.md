<!-- hyperflow-managed version=1 -->
---
description: Build a stack-aware test strategy and command map
agent: test-strategist
---

Create the HyperFlow test map for the current project and task graph.

Steps:
1. Use `hf_read_state` to confirm HyperFlow is initialized and tasks are available or imminent.
2. Use `hf_detect_stack` to identify languages, frameworks, package manager, existing test runners, linters, and typecheck tools.
3. If stack detection is unknown, stop and request stack input; once provided, use `hf_prompt_for_stack`.
4. Use `hf_select_tests` to choose unit, integration, BDD, property/fuzz, coverage, lint, and typecheck strategy based on detected conventions.
5. Use `hf_generate_test_command` to produce runnable commands for the selected gates.
6. Persist the test map with the available HyperFlow test-map tooling, then use `hf_write_state` with `phase: TEST_STRATEGY_READY`.

Expected output:
- Detected stack and confidence/evidence.
- Selected test frameworks and commands.
- Missing dependencies or setup steps requiring approval.
- Next command: `/hf-implement <TASK-ID>` or `/hf-loop`.

Safety constraints:
- Prefer existing project test tools over introducing new dependencies.
- Do not install dependencies automatically.
- Do not invent test commands; commands must match package scripts or ecosystem conventions.
