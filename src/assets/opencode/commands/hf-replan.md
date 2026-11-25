---
description: Create a revised plan version from feedback or changed constraints
agent: planning-master
version: 1.0.0
status: released
---

Revise the current plan using user feedback (`$ARGUMENTS`) or newly discovered constraints.

Steps:
1. Use `hf_read_state` to find the active plan and current phase. If no active plan exists, run the `/hf-plan` workflow instead.
2. Read the current active plan summary and identify what must change from `$ARGUMENTS`.
3. Use `hf_validate_specs` to ensure the source specs still exist and remain testable.
4. Use `hf_write_plan` to create a new plan version; pass `taskDependencies` with one entry per related spec. The command inherits the predecessor's entries for specs that remain related and leaves a newly added spec undeclared until you supply it. Do not mutate the previous plan in place.
5. Use `hf_validate_plan` to compare coverage, risks, and unresolved blockers.
6. Approval is human-initiated: the command records it only when invoked with `--approve`. Do not call `hf_activate_plan` to grant approval; it refuses unless the approval is already recorded. After the approval exists, activation makes the new version active.

Expected output:
- Previous plan ID and new plan ID.
- Bullet list of material changes from the previous plan.
- Coverage and blocker status.
- Next command: `/hf-tasks` if the plan is ready.

Safety constraints:
- Preserve the old plan for audit history.
- Do not hide new risks introduced by the replan.
- Do not continue to task generation if validation fails.
