---
description: Generate a technical implementation plan from validated specs
agent: planning-master
version: 1.0.0
status: released
---

Generate a technical plan for the current HyperFlow specs.

Steps:
1. Use `hf_read_state` and refuse to continue if HyperFlow is not initialized.
2. Use `hf_validate_specs` to verify specs are atomic, testable, and not blocked by unresolved questions.
3. If stack status is unknown, use `hf_detect_stack`; if still unknown, stop and ask the user for stack details before planning.
4. Use `hf_write_plan` to create a new `PLAN-XXXX` that covers architecture, data/contracts, task sequencing, dependencies, risks, and verification strategy. Pass `taskDependencies` with one entry per related spec, mapping each spec id to the specs that must complete first; use an empty list only when the spec is genuinely independent. Omitting the map makes the plan's spec order the execution order.
5. Use `hf_validate_plan` to verify plan coverage against all relevant specs and decisions.
6. Approval is human-initiated: the command records it only when invoked with `--approve`. Do not call `hf_activate_plan` to grant approval; it refuses unless the approval is already recorded. After the approval exists, activation makes the plan active; the kernel owns the phase.

Expected output:
- Plan ID and active status.
- Coverage summary: covered specs, uncovered specs, blocking questions, and risks.
- Key architecture decisions and dependency approvals required.
- Next command: `/hf-tasks` if confirmed, or `/hf-replan <feedback>` if changes are needed.

Safety constraints:
- Do not skip unresolved blocking questions.
- Do not introduce new dependencies without flagging them for approval.
- Do not plan destructive migrations or file deletions without explicit user approval.
