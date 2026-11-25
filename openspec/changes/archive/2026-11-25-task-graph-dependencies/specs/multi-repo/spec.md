# Spec Delta

## MODIFIED Requirements

### Requirement: Single task graph with repository-bound tasks

The project SHALL maintain one task graph in which every task names the registered repository it belongs to, and the scheduler MUST NOT dispatch a task into a repository it does not name. Generated tasks MUST bind a repository: the declared repository when the plan names one, otherwise the primary repository.

#### Scenario: Task runs in its repository

- **WHEN** a task naming one registered repository is executed
- **THEN** the work is scoped to that repository and no other registered repository is modified

#### Scenario: Task without a repository

- **WHEN** a task is created without naming a repository
- **THEN** the task is explicitly assigned the primary repository rather than left unbound

#### Scenario: Generated task is bound

- **WHEN** `/hf-tasks` generates a task for a single-repository project
- **THEN** the task carries the primary repository name, and a registered repository that is not primary when the plan declares it
