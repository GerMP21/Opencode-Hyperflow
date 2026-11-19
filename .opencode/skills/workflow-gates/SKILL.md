<!-- hyperflow-managed version=1 -->
---
name: workflow-gates
description: Quality gate requirements and enforcement guidelines
---

## Quality Gates Reference

### Pre-Planning Gates (Before /hf-plan)

| Gate | Requirement | Tool |
|------|-------------|------|
| stackKnown | Technology stack identified | hf_detect_stack |
| specsAtomic | All specs validated | hf_validate_specs |
| openQuestionsResolved | No blocking questions | Check questions/ dir |

### Pre-Implementation Gates (Before /hf-implement)

| Gate | Requirement | Tool |
|------|-------------|------|
| planApproved | Plan activated | Check state.json |
| tasksAtomic | Task graph generated | hf_write_tasks |
| testsExist | Test strategy ready | Check test-map.json |

### Pre-Ship Gates (Before /hf-ship)

| Gate | Requirement | Tool |
|------|-------------|------|
| unitTestsPass | All unit tests pass | hf_run_tests |
| typecheckPasses | No type errors | hf_run_typecheck |
| lintPasses | No lint errors | hf_run_lint |
| coverageMinimum | Coverage >= threshold | hf_run_coverage |
| bddPasses | BDD scenarios pass | hf_run_bdd |
| fuzzSmokePasses | Fuzz tests pass | hf_run_fuzz |
| ablationSensitive | Tests catch mutations | hf_run_ablation |
| securityReviewPasses | No security issues | hf_security_audit |
| specDrift | No unmapped specs | hf_detect_spec_drift |

### Gate Enforcement

**Critical Gates** (MUST pass):
- unitTestsPass
- typecheckPasses
- securityReviewPasses
- specDrift

**Standard Gates** (SHOULD pass):
- All other gates

**Gate Bypass**:
- Never bypass critical gates
- Document justification for bypassing standard gates
- Get explicit user approval

### Gate Failure Response

1. **Identify failing gate**
2. **Diagnose root cause**
3. **Fix underlying issue**
4. **Re-run verification**
5. **Document if bypassed**

### Quality Score Calculation

Weights (configurable):
- Test Coverage: 25%
- Type Safety: 20%
- Lint Quality: 15%
- Spec Coverage: 20%
- Behavior Stability: 20%

Grade thresholds:
- A: >= 90%
- B: >= 80%
- C: >= 70%
- D: >= 60%
- F: < 60%

**Goal**: Maintain A or B grade for production code
