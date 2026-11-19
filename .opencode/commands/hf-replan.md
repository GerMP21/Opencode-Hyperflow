<!-- hyperflow-managed version=1 -->
---
description: Create a revised plan version from feedback or changed constraints
agent: planning-master
---

Revise the current plan using user feedback (`$ARGUMENTS`) or newly discovered constraints.

Steps:
1. Use `hf_read_state` to find the active plan and current phase. If no active plan exists, run the `/hf-plan` workflow instead.
2. Read the current active plan summary and identify what must change from `$ARGUMENTS`.
3. Use `hf_validate_specs` to ensure the source specs still exist and remain testable.
4. Use `hf_write_plan` to create a new plan version; do not mutate the previous plan in place.
5. Use `hf_validate_plan` to compare coverage, risks, and unresolved blockers.
6. Use `hf_activate_plan` for the new plan only if it validates, then `hf_write_state` with `phase: PLAN_CONFIRMED` and the new `activePlanId`.

Expected output:
- Previous plan ID and new plan ID.
- Bullet list of material changes from the previous plan.
- Coverage and blocker status.
- Next command: `/hf-tasks` if the plan is ready.

Safety constraints:
- Preserve the old plan for audit history.
- Do not hide new risks introduced by the replan.
- Do not continue to task generation if validation fails.
