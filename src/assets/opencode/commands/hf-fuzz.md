---
description: Run fuzz testing to find edge cases and bugs
agent: fuzz-smith
version: 1.0.0
status: released
---

Run fuzz testing including property-based and targeted fuzz tests.

Modes are selected by the first positional token:
- `smoke` (default): quick sanity check.
- `targeted`: focus on specific functions or components.
- `deep`: longer run; requires the explicit `--approve` flag.

Steps:
1. Use hf_run_fuzz with the selected mode (`smoke`, `targeted`, or `deep`).
2. Monitor for:
   - Crashes
   - Assertions failures
   - Property violations
   - Unexpected behavior
3. Report findings with:
   - Number of test runs
   - Failures found
   - Reproduction inputs
   - Stack traces

Fuzz testing helps find edge cases that traditional tests miss.

Recommended usage:
- Run smoke fuzz before commits
- Run property fuzz before releases
- Run targeted fuzz for critical components

After fuzz testing, address any findings before proceeding.
