# release-automation Specification

## Purpose

Defines how a verified HyperFlow project becomes releasable: the gate-checked `/hf-ship` outcome, the release artifact set it must produce at the PRD's paths, and the rule that shipping never publishes, tags, or deploys on its own.

## Requirements

### Requirement: Gate-gated ship readiness
`/hf-ship` SHALL refuse to produce release artifacts while any required quality gate is failing, and the refusal MUST name every blocking gate. Gates that are configured as non-required SHALL NOT block ship readiness even when their recorded value is below the configured threshold.

#### Scenario: Failing required gate blocks release
- **WHEN** `/hf-ship` is invoked and two required gates — for example `unitTestsPass` and `securityReviewPasses` — are failing
- **THEN** shipping is refused, no release artifact is written or overwritten, and the response lists both failing gates by name

#### Scenario: Non-required gate does not block
- **WHEN** `/hf-ship` is invoked while the only unmet gate is a non-required coverage gate below its threshold
- **THEN** shipping proceeds, and the unmet non-required gate is reported as a warning rather than a blocker

### Requirement: Explicit confirmation for a dirty tree
`/hf-ship` SHALL refuse to proceed when the working tree contains uncommitted changes, unless the user explicitly confirms. The refusal MUST identify the modified paths so the user can decide whether to commit, stash, or override.

#### Scenario: Uncommitted changes refuse the run
- **WHEN** `/hf-ship` is invoked with modified or untracked files in the working tree and no explicit confirmation
- **THEN** shipping is refused, the phase is unchanged, the modified paths are listed, and the user is told what confirmation would allow continuing

#### Scenario: Confirmed dirty tree proceeds
- **WHEN** `/hf-ship` is invoked with uncommitted changes and the user explicitly confirms shipping from that state
- **THEN** the release artifacts are generated, and the override plus the dirty paths are recorded in the audit trail

### Requirement: Complete release artifact set
`/hf-ship` SHALL produce the PRD's release artifacts: CI configuration under `.hyperflow/ci/` for each detected provider, release notes at `.hyperflow/release.md`, a rollback plan at `.hyperflow/rollback.md`, a migration checklist, and an observability checklist. The migration and observability checklists SHALL be written alongside the other release artifacts and linked from the release notes.

#### Scenario: All artifacts produced for a detected provider
- **WHEN** `/hf-ship` runs successfully on a project where the continuous-integration provider is detected as GitHub Actions
- **THEN** `.hyperflow/ci/github-actions.yml`, `.hyperflow/release.md`, `.hyperflow/rollback.md`, a migration checklist, and an observability checklist all exist and are non-empty, and the release notes link to the checklists

#### Scenario: Undetected provider is not invented
- **WHEN** `/hf-ship` runs on a project with no GitLab configuration and no GitLab usage
- **THEN** no `.hyperflow/ci/gitlab-ci.yml` is emitted, and the absence of a second provider is stated in the release notes rather than fabricated

### Requirement: Release notes describe the change history
The release notes SHALL describe the changes since the previous release — features, fixes, and breaking changes — and MUST NOT consist only of a version number or a restatement of the version file. When there is no previous release, the notes SHALL describe the initial release content.

#### Scenario: Notes summarize changes since last release
- **WHEN** `/hf-ship` runs on a project that has a recorded previous release and task or plan history newer than it
- **THEN** `.hyperflow/release.md` names the version, the previous version, and a summarized list of changes derived from that history

#### Scenario: First release is described explicitly
- **WHEN** `/hf-ship` runs on a project with no recorded previous release
- **THEN** the release notes identify the release as the first one and describe its content instead of claiming an empty change list against an unknown baseline

### Requirement: Generated CI reflects the project
Generated CI configuration SHALL be derived from the detected stack and the project's configured gates, using the project's own install, lint, typecheck, test, and build commands. It MUST NOT emit a fixed script body that ignores detection. The generated pipeline SHALL include install, lint, typecheck, unit, integration, and build stages where the project supports them, plus configured coverage, fuzz-smoke, and security steps.

#### Scenario: Stack-specific commands appear in the pipeline
- **WHEN** `/hf-ship` generates CI for a detected Node.js project whose configured commands are pnpm scripts
- **THEN** the generated workflow invokes those pnpm scripts, and contains no command that was not derived from the detected stack or the project's configuration

#### Scenario: Gates drive pipeline steps
- **WHEN** `/hf-ship` generates CI for a project whose gate configuration requires `securityReviewPasses` and `coverageMinimum`
- **THEN** the generated pipeline contains a security step and a coverage step that fail the build when the corresponding configured gate fails

### Requirement: Fuzz smoke is non-blocking unless required
The generated pipeline SHALL include a fuzz smoke step configured as non-blocking unless the project's own gate configuration marks the fuzz gate as required.

#### Scenario: Fuzz smoke does not fail the build by default
- **WHEN** CI generated for a project whose fuzz gate is not configured as required executes the fuzz smoke step and that step fails
- **THEN** the pipeline reports the fuzz smoke result while continuing, and the overall build status is not failed by it

#### Scenario: Required fuzz gate blocks the build
- **WHEN** CI generated for a project whose fuzz gate is configured as required executes a failing fuzz smoke step
- **THEN** the pipeline fails, because the project's configuration makes that gate blocking

### Requirement: No unprompted deploy step
Release artifacts and generated CI MUST NOT contain any deploy, publish, release-creation, or production-credential step that executes without explicit approval, and deployment SHALL remain denied by default.

#### Scenario: Generated pipeline stops before deployment
- **WHEN** generated CI is inspected, or runs to completion with no approval granted
- **THEN** no deploy or publish job executes, and no production credential or environment is referenced by a job that runs automatically

#### Scenario: Deploy remains denied
- **WHEN** any automated or agent-initiated action attempts a deployment during or after shipping without an approval record
- **THEN** the action is refused by the permission layer, and the refusal is recorded

### Requirement: Release actions are instructions, never automations
Publishing, tagging, and deploying SHALL be emitted as checklist instructions surfaced to the user, never performed by `/hf-ship`. Each instruction MUST state the action and the approval it requires, and SHALL only run after that approval is explicitly granted.

#### Scenario: Ship performs no remote side effects
- **WHEN** `/hf-ship` completes successfully on a project with a configured remote
- **THEN** no tag, commit, push, package publication, release creation, or deployment has occurred, and the response contains the corresponding checklist items

#### Scenario: Approved instruction is executed deliberately
- **WHEN** the user explicitly approves a checklist item that publishes or tags the release
- **THEN** the action is executed as a separately approved step and the approval and result are recorded in the audit trail

### Requirement: Legal entry and recorded outcome
A project SHALL reach the ship-ready phase only through the workflow's legal transition into that phase, and the release outcome SHALL be recorded in the audit trail with the artifacts produced and the time of the run.

#### Scenario: Ship from a non-shippable phase is refused
- **WHEN** `/hf-ship` is invoked while the project is in a phase from which the ship-ready phase is not legally reachable
- **THEN** the transition is refused, no release artifact is produced, and the response names the current phase and the legal next action

#### Scenario: Successful run is auditable
- **WHEN** `/hf-ship` completes and the project enters the ship-ready phase
- **THEN** the audit trail records the phase transition, the timestamp, the list of artifacts written, and whether the dirty-tree confirmation was used

### Requirement: Publish runs the full release gate

A publish SHALL run typecheck, lint, documentation check, phase check, tests, build, and `release:check` before the tarball is produced. A failing step MUST abort the publish. CI SHALL run the same gate, and `prepublishOnly` MUST NOT be a build-only step. The packed-install step MUST prove the packed file set without requiring registry access, and MUST still run the installed CLI and import the installed entry.

#### Scenario: A failing test blocks publish

- **WHEN** `npm publish` runs while a test fails
- **THEN** the publish aborts before producing a tarball

#### Scenario: CI runs the gate

- **WHEN** a pull request targets main
- **THEN** CI runs the release gate, not only the unit checks

#### Scenario: Gate runs without registry access

- **WHEN** the release gate runs on a machine with no registry access and a cold package cache
- **THEN** the packed-install step still completes, because it materialises the tarball locally instead of installing it from a registry

#### Scenario: Packed file set is loaded

- **WHEN** the packed-install step materialises the tarball into a temporary project
- **THEN** it runs the installed CLI to perform an install and imports the installed plugin entry, and the plugin definition loads

### Requirement: Package metadata names the real repository

The manifest's `repository`, `homepage`, and `bugs` URLs SHALL resolve to the project's actual remote. The manifest version SHALL have a matching changelog entry with a date, and the README status MUST agree with that version.

#### Scenario: URLs resolve

- **WHEN** the repository URL is opened
- **THEN** it reaches the project, not a missing repository

#### Scenario: Version has a release entry

- **WHEN** the manifest version is read
- **THEN** the changelog contains an entry for that exact version

#### Scenario: Status agrees

- **WHEN** the README states a release status
- **THEN** it names the same version as the manifest, or marks the next version as unreleased

### Requirement: The published tarball is the runtime surface

The package `files` list SHALL include the compiled output and packaged assets once, not a duplicate source asset tree. The `exports` map MUST resolve every advertised entry to an existing file with a matching type declaration.

#### Scenario: No duplicate assets

- **WHEN** the tarball contents are listed
- **THEN** the agent, command, and skill assets appear once, under `dist/assets`

#### Scenario: Export resolves

- **WHEN** a consumer imports an advertised subpath
- **THEN** the runtime file and its `.d.ts` exist at the mapped paths
