# Design

## Context

`taskFromSpec` hardcodes empty dependencies and `parallelizable: true`, and omits `repo` (`src/tools/tasks.ts:98-121`). `PlanFrontmatterSchema` has no dependency field (`src/core/schemas/index.ts:298-310`), so "populated from the plan" is currently impossible. `validateTasks` rejects unknown dependencies and cycles but accepts an all-empty graph. `docs/schemas.md:359,379` already describes the intended contract.

## Goals / Non-Goals

**Goals:**

- A generated graph carries real dependency edges or is refused.
- A plan can declare independence explicitly.
- Every task names a repository.
- The scheduler's existing dependency/conflict rules become effective on generated graphs.

**Non-Goals:**

- Changing the scheduler's scheduling or merge algorithm.
- Inferring semantic dependencies from prose.
- Changing the task id scheme.

## Decisions

### D1: Dependencies live in the plan

Add an optional strict field to `PlanFrontmatterSchema`:

```ts
task_dependencies: z.record(SpecIdSchema, z.array(SpecIdSchema)).optional()
```

`/hf-plan` and `/hf-replan` write one entry per relevant spec, with `[]` for an item that is genuinely independent. An absent map is “not declared”, not “all independent”. This distinguishes the two cases the scheduler cares about.

Alternative: add `depends_on` to every spec. Rejected: dependency between work items is a planning concern, not a property of the behavior contract.

### D2: `/hf-tasks` refuses an undeclared multi-task plan

Map spec ids to task ids. For each task, `dependencies = depends_on = mapped(task_dependencies[specId])`. If any relevant spec has no entry and the plan yields more than one task, refuse with the missing spec ids. A one-task plan needs no map.

### D3: Parallelizability is derived

`parallelizable = dependencies.length === 0 && no other task shares an expected file`. Store the snapshot for reporting; the scheduler still derives the real decision at run time.

### D4: Repository binding

`repo = plan/spec-declared repository ?? workspace primary`. Validate the name against the workspace manifest before writing; an unknown name is refused. This satisfies the multi-repo requirement without requiring the plan to repeat the primary.

### D5: Migration and compatibility

An existing plan without `task_dependencies` is not invalid; `/hf-tasks` refuses only when it would otherwise produce a flat multi-task graph. Add the field to the plan template and to `docs/schemas.md`. No state migration is needed; the plan schema is additive and optional.

### D6: Tests

Cover: explicit edges, explicit `[]` independence, refusal of an undeclared multi-spec plan, derived parallelizable, primary-repo binding, and a scheduler run that actually overlaps two declared-independent tasks.

## Risks / Trade-offs

- **Existing plans cannot generate tasks until re-planned** → the refusal is explicit and names the missing entries; `/hf-replan` can add them. This is better than a silently flat graph.
- **A plan author can declare a wrong dependency** → the graph is still valid; the scheduler only follows what was declared. Review is the gate.
- **File overlap is a scheduling conflict, not a dependency** → it is not written as an edge; the scheduler serialises it at run time.
