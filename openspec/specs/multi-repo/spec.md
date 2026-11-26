# multi-repo Specification

## Purpose

Defines how a HyperFlow project represents more than one repository: registration with roles, per-repository artifact ownership and quality gates, per-repository stack detection, and a single task graph whose tasks name their owning repository. Single-repository projects remain the default and behave unchanged.

## Requirements

### Requirement: Multiple repositories with roles

A project SHALL be able to register more than one repository, each with a path and a role, and exactly one registered repository MUST be designated the primary repository.

#### Scenario: Registering repositories
- **WHEN** a workspace is configured with three repository paths and a role for each
- **THEN** each is listed in the workspace manifest with its role, and one is marked primary

#### Scenario: Duplicate registration refused
- **WHEN** the same repository path is registered twice
- **THEN** the second registration is refused and the manifest is unchanged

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

### Requirement: Unregistered repository refused

A task that names a repository absent from the workspace manifest MUST be refused at creation or at execution, and the refusal MUST identify the unknown repository.

#### Scenario: Unknown repository rejected
- **WHEN** a task naming a repository absent from the manifest is submitted
- **THEN** the task is refused, the manifest is unchanged, and the refusal names the unknown repository

#### Scenario: Registered task is accepted
- **WHEN** a task names a repository that is present in the manifest
- **THEN** the task is accepted and its repository binding is preserved

### Requirement: Artifacts follow repository ownership

Workflow evidence and gate results SHALL be written to the repository that produced them, while the aggregate quality report MUST remain in the primary repository and MUST include the gate results of every registered repository. Project-wide artifacts — workflow state, specs, plans, questions, decisions, and the task graph — SHALL remain in the primary repository, because they describe the project rather than one repository.

#### Scenario: Per-repository gates roll up

- **WHEN** quality gates run for tasks in two different registered repositories
- **THEN** each repository holds its own evidence, and the primary repository's aggregate report lists the gate results for both

#### Scenario: Aggregate report names repositories

- **WHEN** the aggregate quality report is inspected
- **THEN** every gate result is attributable to the repository in which it was produced

#### Scenario: Project-wide artifacts stay in the primary repository

- **WHEN** a multi-repository project writes its state, specs, plans, or task graph
- **THEN** those artifacts are written to the primary repository and are not duplicated into a secondary repository

#### Scenario: Roll-up is written by verification

- **WHEN** `/hf-verify` runs in a multi-repository project
- **THEN** it writes the per-repository gate roll-up to a stable path in the primary repository and the verification result references it

### Requirement: Stack detected per repository

Stack detection SHALL be performed for each registered repository independently and MUST report a separate language and tooling set per repository, without merging them into one project-wide answer. Initialisation SHALL run detection for every registered repository and persist the result with the workspace manifest.

#### Scenario: Mixed stacks detected

- **WHEN** a workspace contains a TypeScript repository and a Python repository
- **THEN** detection reports those stacks separately and attributes each to its repository

#### Scenario: Workspace layout is attributed

- **WHEN** a registered repository declares a workspace layout containing further packages
- **THEN** those packages are reported as part of that repository's detection rather than as separate registrations

#### Scenario: Initialisation records per-repository stacks

- **WHEN** `/hf-init` runs in a project whose workspace manifest registers more than one repository
- **THEN** every registered repository is detected and its language and tooling set is persisted with the manifest, and a detection failure in one repository is reported without discarding the others

### Requirement: PRD ingestion respects registration

A PRD located in any registered repository SHALL be ingestible even when it lies outside the primary repository, while a PRD outside every registered repository MUST remain refused unless an explicit allowance is set.

#### Scenario: PRD in a secondary repository
- **WHEN** a PRD path inside a registered secondary repository is ingested
- **THEN** the document is read and the generated artifacts are attributed to the project

#### Scenario: PRD outside the workspace
- **WHEN** a PRD path outside every registered repository is ingested without an explicit allowance
- **THEN** ingestion is refused and the refusal names the path

### Requirement: Workspace manifest is versioned state

The workspace manifest SHALL be versioned with the rest of the project state, MUST migrate alongside it, and MUST be the single source of truth for which repositories exist and what role each has.

#### Scenario: Manifest survives migration
- **WHEN** a project state written before multi-repository support is opened
- **THEN** a manifest is created containing exactly the former single repository as primary, and no recorded repository is lost

#### Scenario: Manifest is the authority
- **WHEN** repository membership is queried for a project with a manifest
- **THEN** the answer comes from the manifest and not from re-scanning the filesystem

### Requirement: Single-repository behaviour unchanged

A project that registers one repository SHALL behave exactly as it did before multi-repository support existed, with no additional confirmation or configuration required.

#### Scenario: Existing project continues
- **WHEN** an existing single-repository project is upgraded and the workflow is resumed
- **THEN** all commands, artifacts, and gates behave as before and the manifest describes one primary repository

#### Scenario: Migration preserves artifacts
- **WHEN** an existing project is migrated to the versioned manifest
- **THEN** existing artifacts remain in place and are attributed to the primary repository
