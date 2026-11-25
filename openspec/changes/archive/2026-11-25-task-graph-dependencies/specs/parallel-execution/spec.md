# Spec Delta

## ADDED Requirements

### Requirement: Task generation uses declared dependencies

`/hf-tasks` SHALL write explicit dependencies for every generated task from the plan's `task_dependencies` declaration, mapping spec ids to task ids. A multi-task plan with no dependency declaration MUST be refused instead of written with empty dependency arrays, and the refusal MUST name the missing plan entries.

#### Scenario: Dependent tasks get edges

- **WHEN** the plan declares `SPEC-0002` depends on `SPEC-0001`
- **THEN** the generated task for `SPEC-0002` lists the task for `SPEC-0001` in `dependencies` and `depends_on`

#### Scenario: Independent tasks are declared

- **WHEN** the plan declares `SPEC-0003` with an empty dependency list
- **THEN** its task has no dependencies and is eligible to run alongside other independent tasks

#### Scenario: Undeclared multi-task plan is refused

- **WHEN** the plan has two or more relevant specs and no `task_dependencies` entries
- **THEN** `/hf-tasks` refuses, writes no flat graph, and names the missing entries

#### Scenario: Parallelizable is derived

- **WHEN** a task has no dependencies and its expected files do not overlap another ready task
- **THEN** it is marked parallelizable; a dependent or overlapping task is not
