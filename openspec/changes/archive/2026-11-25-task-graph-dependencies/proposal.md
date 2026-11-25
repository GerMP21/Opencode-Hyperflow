# Proposal

## Why

`hf_write_tasks` maps each spec to a task and hardcodes `dependencies: []`, `depends_on: []`, `parallelizable: true` (`src/tools/tasks.ts:108,111,116`), and never assigns `repo`. `validateTasks` accepts the flat graph. As a result every generated graph is dependency-free: the scheduler serialises it with "No task declares a dependency", `--parallel` never runs concurrently, and multi-repo tasks are not repository-bound. The docs and `docs/schemas.md` claim dependencies are populated from the plan, but the plan schema has no field that carries them, so the claim cannot be implemented as written.

## What Changes

- Add a machine-readable dependency declaration to the plan: `task_dependencies` maps each spec to the specs that must complete first, with an explicit empty list for a genuinely independent item.
- `/hf-plan` and `/hf-replan` SHALL write one entry per relevant spec; `/hf-tasks` SHALL map spec ids to task ids and write `dependencies` and `depends_on`.
- A multi-task plan with no dependency declaration MUST be refused by `/hf-tasks` rather than written flat, naming the missing plan entries.
- Derive `parallelizable` from declared dependencies plus file overlap; never hardcode `true`.
- Bind every generated task to a registered repository: the task's declared repo when present, otherwise the primary repository.
- Recompute and validate the DAG; keep the unknown-dependency and cycle refusals.
- Add tests that a generated graph carries edges, parallelises disjoint declared-independent tasks, serialises dependent ones, and binds the primary repo.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `parallel-execution`: task generation uses declared dependencies and refuses a graph with no dependency data.
- `multi-repo`: generated tasks are repository-bound, defaulting to the primary repository.

## Impact

- `src/core/schemas/index.ts` (PlanFrontmatter `task_dependencies`), `src/tools/planning.ts`, `src/tools/tasks.ts`
- `src/workflows/commands/plan.ts`, `replan.ts`, `tasks.ts`
- `.hyperflow/task-dag.mmd` rendering and `docs/schemas.md`
- Tests: planning, tasks, scheduler, multi-repo
