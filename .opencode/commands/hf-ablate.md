<!-- hyperflow-managed version=1 -->
---
description: Run ablation testing to identify weak tests
agent: ablation-analyst
---

Run ablation testing to measure test suite sensitivity and identify weak tests.

What is ablation testing?
- Systematically removes/modifies code behavior
- Checks if tests catch the mutations
- Identifies tests that don't actually verify behavior

Steps:
1. Use hf_run_ablation to:
   - Generate code mutations (small behavior changes)
   - Run test suite against each mutation
   - Track which mutations are caught
2. Analyze results:
   - Caught mutations: Tests are working
   - Missed mutations: Weak or missing tests
3. Generate sensitivity report with:
   - Overall test suite sensitivity score
   - Specific weak areas
   - Recommendations for improvement

Benefits:
- Find tests that always pass
- Identify untested behaviors
- Improve test suite quality
- Build confidence in tests

After ablation, strengthen weak tests and re-run /hf-verify.
