# Spec Delta

## MODIFIED Requirements

### Requirement: Task generation uses declared dependencies

`/hf-tasks` SHALL write explicit dependencies for every generated task from the plan's `task_dependencies` declaration, mapping spec ids to task ids. It MUST NOT synthesize edges from spec order or any other implicit sequence. A multi-task plan with no dependency declaration MUST be refused instead of written with empty dependency arrays or a fabricated serial chain, and the refusal MUST name the missing plan entries.

#### Scenario: Dependent tasks get edges

- **WHEN** the plan declares `SPEC-0002` depends on `SPEC-0001`
- **THEN** the generated task for `SPEC-0002` lists the task for `SPEC-0001` in `dependencies` and `depends_on`

#### Scenario: Independent tasks are declared

- **WHEN** the plan declares `SPEC-0003` with an empty dependency list
- **THEN** its task has no dependencies and is eligible to run alongside other independent tasks

#### Scenario: Undeclared multi-task plan is refused

- **WHEN** the plan has two or more relevant specs and no `task_dependencies` entries
- **THEN** `/hf-tasks` refuses, writes no flat graph and no serial chain, and names the missing entries

#### Scenario: No edge is invented

- **WHEN** the plan has two specs in file order but declares no dependency between them
- **THEN** task generation invents no edge, and the plan is refused until the planning step declares the relationship

#### Scenario: Parallelizable is derived

- **WHEN** a task has no dependencies and its expected files do not overlap another ready task
- **THEN** it is marked parallelizable; a dependent or overlapping task is not

## ADDED Requirements

### Requirement: Re-plan preserves declared dependencies

A re-plan SHALL preserve the superseded plan's `task_dependencies` entries for every spec that remains related. A spec introduced by the re-plan MUST remain undeclared unless the planner supplies an entry for it; it MUST NOT inherit a fabricated edge. An explicit declaration supplied to the re-plan replaces the inherited map.

#### Scenario: Declared independence survives a re-plan

- **WHEN** the predecessor plan declares `SPEC-0001` and `SPEC-0002` independent and the re-plan retains both specs
- **THEN** the new plan version also declares both independent, and their tasks may still run concurrently

#### Scenario: A new spec is left undeclared

- **WHEN** the re-plan adds `SPEC-0003` and the planner supplies no entry for it
- **THEN** the new plan has no entry for `SPEC-0003`, and `/hf-tasks` refuses while naming that spec

#### Scenario: Explicit declaration replaces inheritance

- **WHEN** the planner supplies a complete dependency map to the re-plan
- **THEN** that map is written instead of the predecessor's, and the plan records the supplied edges

### Requirement: Generated graph provenance is durable

The tasks file SHALL record whether its dependency data was declared by a plan. That record MUST survive a non-terminal task status change and a task appended by a bugfix or refactor workflow. A task appended to a generated graph MUST bind the primary repository when it names none. The scheduler MUST continue to treat the generated graph's empty dependency sets as declared independence after either change.

#### Scenario: A status change keeps the provenance

- **WHEN** a task's status is changed through the direct task-update path
- **THEN** the graph still records that its dependencies were declared, and the scheduler does not fall back to serialising it as undeclared

#### Scenario: An appended workflow task keeps the provenance

- **WHEN** the bugfix or refactor workflow appends a task to a generated graph
- **THEN** the provenance record is preserved, the appended task names the primary repository, and the existing tasks keep their edges

#### Scenario: Independence still schedules concurrently

- **WHEN** a generated graph with declared-independent, disjoint tasks gains an appended workflow task and is scheduled
- **THEN** the independent tasks still run concurrently rather than being serialised by a lost marker
