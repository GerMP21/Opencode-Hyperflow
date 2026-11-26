# Spec Delta

## MODIFIED Requirements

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
