<!-- hyperflow-managed version=1 -->
---
description: Run fuzz testing to find edge cases and bugs
agent: fuzz-smith
---

Run fuzz testing including property-based and targeted fuzz tests.

Types of fuzz testing:
- Smoke: Quick sanity check (fast)
- Property-based: Test invariants with random inputs
- Targeted: Focus on specific functions/components

Steps:
1. Use hf_run_fuzz with appropriate mode:
   - smoke: Quick validation
   - property: Test invariants
   - targeted: Deep testing of critical paths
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
