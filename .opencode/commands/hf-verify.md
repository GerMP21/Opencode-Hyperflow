<!-- hyperflow-managed version=1 -->
---
description: Run HyperFlow quality gates and summarize verification evidence
agent: hyper-conductor
---

Verify the project against HyperFlow quality gates before review or shipping.

Steps:
1. Use `hf_read_state` to understand current phase, active plan, task status, and stack status.
2. Use `hf_verify_project` to run the configured gates: tests, coverage, lint, typecheck, spec drift, behavior drift, security audit, fuzz smoke, and ablation where configured.
3. Use individual tools as needed for clearer evidence: `hf_run_tests`, `hf_run_lint`, `hf_run_typecheck`, `hf_run_coverage`, `hf_run_fuzz`, `hf_run_ablation`, `hf_security_audit`, `hf_detect_spec_drift`, and `hf_detect_behavior_drift`.
4. If a log is too large, use `hf_parse_failures` before summarizing it.
5. Use `hf_score_quality` to compute the overall quality score.
6. Use `hf_write_state` with `phase: VERIFIED` only when required gates pass; otherwise use `phase: BLOCKED` or keep the current phase and report failures.

Expected output:
- Gate table with command, status, and evidence path/log summary.
- Overall quality score and pass/fail result.
- Actionable failure list with suggested fixes.
- Next command: `/hf-review` or `/hf-ship` only if verification passes.

Safety constraints:
- Never claim a gate passed without command output or tool evidence.
- Do not mark verification successful when required gates are skipped or setup-required.
- Do not fix failures inside `/hf-verify`; report them unless explicitly instructed to repair.
