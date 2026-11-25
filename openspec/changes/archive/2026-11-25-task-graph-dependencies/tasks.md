# Tasks

## 1. Plan contract

- [x] 1.1 Add optional strict `task_dependencies: Record<SpecId, SpecId[]>` to `PlanFrontmatterSchema`; update the plan template and `docs/schemas.md`.
- [x] 1.2 Make `/hf-plan` and `/hf-replan` write one entry per relevant spec, defaulting to `[]` only when the planner declares independence.
- [x] 1.3 Add schema and planning tests for present, empty, and absent maps.

## 2. Task generation

- [x] 2.1 Map spec ids to task ids and write `dependencies` and `depends_on` for every task.
- [x] 2.2 Refuse a multi-task plan with a missing dependency entry, naming the spec ids, before writing anything.
- [x] 2.3 Derive `parallelizable` from dependencies plus file overlap instead of hardcoding `true`.
- [x] 2.4 Bind `repo` to the declared repository or the primary; refuse an unregistered name.
- [x] 2.5 Add tests: explicit edges, declared independence, refusal, derived parallelizable, primary binding.

## 3. Scheduler integration

- [x] 3.1 Add a test that a generated graph with declared-independent disjoint tasks actually runs them concurrently.
- [x] 3.2 Add a test that a generated dependent graph starts in dependency order.
- [x] 3.3 Re-render `task-dag.mmd` from the populated graph and test the edges.

## 4. Verification

- [x] 4.1 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run build`, `npx vitest run`, and `npm run release:check`; record the exit statuses.
