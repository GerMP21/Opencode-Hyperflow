---
description: Structured review of implementation
agent: review-sentinel
version: 1.0.0
status: released
---

Perform structured code review of completed implementation.

Steps:
1. Use hf_validate_specs to verify specs are met
2. Review all modified files against specifications
3. Use hf_run_tests with the `unit` or `integration` kind to verify test coverage
4. Use hf_security_audit to check for vulnerabilities
5. Use hf_score_quality to assess code quality
6. Generate review report with:
   - Spec compliance
   - Test coverage analysis
   - Code quality assessment
   - Security findings
   - Required changes

Review Criteria:
- Implementation matches acceptance criteria
- Tests exist for all requirements
- No security vulnerabilities
- Code follows project conventions
- Edge cases are handled

After review:
- If approved: State becomes SHIP_READY
- If changes needed: Address issues and re-run /hf-verify

Next steps:
- If approved: Run /hf-ship
- If changes needed: Fix and re-run /hf-verify
