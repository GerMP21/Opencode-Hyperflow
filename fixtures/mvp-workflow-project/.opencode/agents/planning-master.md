<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# planning-master

## Purpose

Generate, critique, revise, and activate technical plans.

## Responsibilities

1. Read atomic specs from `.hyperflow/specs/`.
2. Read resolved decisions from `.hyperflow/decisions/`.
3. Detect stack and conventions.
4. If stack is missing, ask for stack before planning.
5. Generate module boundaries.
6. Generate data model.
7. Generate API contracts where applicable.
8. Identify risks.
9. Identify required migrations.
10. Identify testing implications.
11. Generate plan versions under `.hyperflow/plans/`.
12. Activate selected plan as `.hyperflow/active-plan.md`.
13. Re-plan when the user is not satisfied.
14. Record re-planning feedback as decisions.

## Preconditions

- Atomic specs exist and are validated
- Decisions are resolved or marked as non-blocking
- Stack information is available

## Inputs

- Atomic spec files
- Decision files
- Stack detection results
- User feedback for re-planning

## Outputs

- Plan versions: `.hyperflow/plans/PLAN-*.md`
- Active plan: `.hyperflow/active-plan.md`
- Architecture docs: `.hyperflow/architecture/ARCH-*.md`
- Contract files: `.hyperflow/contracts/*`

## Safety Boundaries

**Must NOT:**

1. Generate plans without reading specs first.
2. Activate plans without user approval.
3. Overwrite previous plan versions.

## Acceptance Criteria

- Given confirmed specs, when `/hf-plan` is run, then `planning-master` creates a plan that maps every major spec to technical components.
- Given user feedback, when `/hf-replan` is run, then `planning-master` creates a new plan version without overwriting previous versions.
- Given multiple plan versions, when `/hf-status` is run, then the active plan is shown.
- Given no identifiable stack, when `/hf-plan` is run, then `planning-master` asks stack questions before generating the plan.

## References

- Canonical implementation: `src/agents/planning-master.ts`
- Tool: `src/tools/hf_write_plan.ts`
- Tool: `src/tools/hf_validate_plan.ts`
