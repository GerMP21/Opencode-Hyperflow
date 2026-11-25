# parallel-execution Specification

## Purpose

Defines how HyperFlow executes independent tasks concurrently without violating the task graph: dependency-safe ordering, conflict-aware grouping, isolated working copies, deterministic merge-back, and a resumable run whose every outcome is recorded.

## Requirements

### Requirement: Dependency-safe start order
A task SHALL be started only when every task in its declared dependency set is complete and successful. A task whose prerequisite is pending, running, or blocked MUST NOT be started, regardless of which file group it belongs to.

#### Scenario: Dependent task in another group waits
- **WHEN** a run has a ready task whose dependency belongs to a different file-overlap group and is still running
- **THEN** the ready task is not started until that dependency completes, and the run records the wait rather than starting it early

#### Scenario: Blocked prerequisite propagates
- **WHEN** a task's dependency ends as failed or blocked
- **THEN** the dependent task is not started and is itself recorded as blocked with the prerequisite named as the reason

### Requirement: Task graph declares dependencies
Tasks SHALL carry explicit dependencies, expected files, and a parallelizable marking derived from the plan, and the task graph MUST reject a dependency on an unknown task or a dependency cycle rather than accepting it.

#### Scenario: Dependencies are present after task generation
- **WHEN** the task graph is generated for a plan with at least two ordered work items
- **THEN** the dependent task lists its prerequisites explicitly and is not marked parallelizable while a prerequisite is incomplete

#### Scenario: Invalid graph is rejected
- **WHEN** a task graph is written that references a dependency identifier with no matching task, or that forms a cycle
- **THEN** the graph is rejected with the offending identifiers, and the previous task graph is preserved

### Requirement: Conflict-free concurrency
Two tasks whose expected file sets overlap SHALL never execute concurrently, even when their dependencies permit both to start.

#### Scenario: Overlapping tasks are serialized
- **WHEN** two ready tasks both declare the same file in their expected file sets
- **THEN** one runs to completion before the other starts, and the run reports the pairing that forced serialization

#### Scenario: Disjoint tasks run together
- **WHEN** two ready tasks declare disjoint file sets and no unmet dependencies
- **THEN** both are eligible for concurrent execution, bounded by the configured concurrency limit

### Requirement: Isolated execution copies
Each concurrently executed task SHALL run in its own isolated working copy of the project, so that edits made by one task cannot appear in another task's copy before merge-back.

#### Scenario: Concurrent edits cannot collide
- **WHEN** two tasks run concurrently and each edits a file the other never declared
- **THEN** neither task observes the other's edit in its copy during execution

#### Scenario: Base revision is shared
- **WHEN** a concurrent task starts
- **THEN** its copy is created from the same recorded base revision as the other tasks in the run, so results are comparable on merge-back

### Requirement: Deterministic merge-back with reported conflicts
The results of concurrent tasks SHALL be merged back in a deterministic order that does not depend on wall-clock completion time. A merge conflict MUST leave the affected task blocked, be recorded in the scheduler results artifact, and be reported to the user; it MUST NOT be discarded or silently resolved.

#### Scenario: Merge order is reproducible
- **WHEN** the same set of task results is merged back twice from the same base revision
- **THEN** the resulting tree and the recorded merge order are identical, regardless of which task finished first

#### Scenario: Merge conflict blocks the task
- **WHEN** a task's result conflicts with already merged changes at merge-back time
- **THEN** the affected task is marked blocked, its result is preserved, and the run reports the conflicting paths and the task that blocks it

### Requirement: Resumable runs
A run interrupted while tasks are in flight SHALL be resumable from the scheduler results artifact without re-executing tasks already recorded complete.

#### Scenario: Completed tasks are not redone
- **WHEN** a run is resumed after an interruption and the results artifact records three completed tasks
- **THEN** those three tasks are not executed again, and the run continues from the first incomplete task

#### Scenario: In-flight task is treated as unfinished
- **WHEN** a run is resumed and the results artifact shows a task that started but never recorded an outcome
- **THEN** the task is re-executed in a fresh isolated copy, and the discarded partial attempt is noted in the results

### Requirement: Bounded, configurable concurrency
The number of tasks executed concurrently SHALL be configurable and bounded by a documented maximum, and a configured value outside the permitted range MUST be rejected or clamped with an explicit report.

#### Scenario: Limit is honored
- **WHEN** a run has more ready non-conflicting tasks than the configured concurrency limit
- **THEN** no more than that limit of tasks run at once, and the remaining tasks wait in a recorded queue

#### Scenario: Out-of-range value is handled explicitly
- **WHEN** a concurrency value of zero, a negative value, or a value above the maximum is configured
- **THEN** the run either refuses to start with a message naming the permitted range or clamps to the nearest permitted value and reports the clamp, and never runs unbounded

### Requirement: Loop stops at boundaries
The loop command SHALL stop at a checkpoint, a blocker, or the repair limit even when more tasks are ready, and MUST report which boundary stopped it along with the next legal action.

#### Scenario: Blocker stops a run with ready work remaining
- **WHEN** the loop is running and a task ends failed or blocked while other tasks remain ready
- **THEN** the loop stops, reports the blocker and the remaining ready tasks, and does not start them

#### Scenario: Repair limit stops repeated failures
- **WHEN** the loop reaches the configured repair limit while attempting to recover the same task
- **THEN** the loop stops, reports the limit as the boundary, and does not attempt another repair without user input

### Requirement: Every outcome is recorded
The outcome of every task in a run — completed, failed, or blocked — SHALL be recorded in the scheduler results artifact, and the project's recorded metrics SHALL reflect those outcomes.

#### Scenario: Mixed run is fully accounted for
- **WHEN** a run ends with some tasks completed, one failed, and one blocked by a merge conflict
- **THEN** the results artifact lists an entry for each task in the run with its final state and reason, and the project's metrics count them in the corresponding categories

#### Scenario: No task disappears from the record
- **WHEN** the scheduler results artifact of a finished run is inspected
- **THEN** every task the run selected appears exactly once, and no task selected by the run is missing from the record

### Requirement: Parallelizability is derived, not asserted
The set of tasks executed in parallel SHALL be derived at scheduling time from declared dependencies and file overlap. A task's stored parallelizable flag alone MUST NOT be sufficient to schedule it concurrently.

#### Scenario: Stored flag cannot override dependencies
- **WHEN** a task is marked parallelizable but has an incomplete dependency or overlaps a running task's files
- **THEN** it is not executed concurrently, and the run reports the reason its flag was overridden

#### Scenario: Empty dependency data is not trusted as independence
- **WHEN** tasks carry no dependency information at all
- **THEN** the run does not treat them as mutually independent by default; it reports the missing dependency data as a blocker or serializes them, rather than running them concurrently on the assumption that they are unrelated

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
