# browser-e2e Specification

## Purpose

Defines browser end-to-end testing as an optional evidence source: how the test map expresses it, how a configured end-to-end command is run and recorded, how a missing configuration is reported, and how browser automation becomes available through the host rather than through a bundled driver.

## Requirements

### Requirement: Test map expresses a browser end-to-end suite

The test map SHALL be able to record a browser end-to-end suite alongside the existing test kinds, including the selected framework, the command, and any missing dependencies. The framework MUST be recorded as its own field, so a consumer can tell which framework was selected without parsing the command.

#### Scenario: Existing framework preferred

- **WHEN** a project already declares a browser end-to-end framework and the test map is generated
- **THEN** the map records that framework and its existing command

#### Scenario: Missing dependency recorded, not installed

- **WHEN** no browser end-to-end framework is present and the selection determines one is needed
- **THEN** the map records the missing dependency and requires approval before anything is installed

#### Scenario: Command still emitted

- **WHEN** a browser end-to-end framework is missing
- **THEN** the map still records the command that would run the suite and marks it as requiring setup

#### Scenario: Framework is recorded separately from the command

- **WHEN** the test map records a suite for a detected framework
- **THEN** the framework name is stored in its own field, and a map written before that field existed still reads as having no recorded framework rather than an inferred one

### Requirement: End-to-end runs are recorded like any other gate

When a browser end-to-end suite is configured, executing it SHALL run the configured command and record the result, the duration, and the evidence consistently with other test kinds. When the test map names a repository that is no longer registered, the gate MUST fail with a named reason instead of running the suite in another repository.

#### Scenario: Passing run recorded

- **WHEN** a configured browser end-to-end command exits successfully
- **THEN** a passing result, its duration, and the captured evidence are recorded

#### Scenario: Run is scoped to the owning repository

- **WHEN** a browser end-to-end suite belongs to a registered secondary repository in a multi-repository project
- **THEN** the command runs in that repository and the result is attributed to it

#### Scenario: Missing owning repository fails the gate

- **WHEN** the test map names an owning repository that the workspace no longer registers
- **THEN** the browser gate fails and names the missing repository, and the suite is not run in the primary repository

### Requirement: Unconfigured browser gate reports setup-required

When no browser end-to-end suite is configured, the browser gate SHALL report setup-required and MUST NOT fail the project or block release.

#### Scenario: Absent suite does not fail
- **WHEN** the browser gate is evaluated for a project with no browser suite
- **THEN** the gate reports setup-required and the overall project status is unaffected

#### Scenario: Release is not blocked
- **WHEN** a project with no browser suite reaches release verification
- **THEN** the setup-required browser gate does not block the release

### Requirement: End-to-end evidence is referenced by the quality report

Browser end-to-end evidence SHALL be stored at a stable location that the aggregate quality report references, so a gate result and its artifact remain linked across runs.

#### Scenario: Report links evidence
- **WHEN** the quality report is generated after a browser run
- **THEN** the browser gate entry references the stored evidence location

#### Scenario: Evidence accumulates per run
- **WHEN** the browser suite runs more than once
- **THEN** each run's evidence is retained and the report references the most recent run

### Requirement: Failed browser run is a failed gate

A browser end-to-end run that fails SHALL be reported as a failed gate with its evidence, and MUST NOT be reclassified as setup-required, skipped, or non-blocking.

#### Scenario: Failing run reported
- **WHEN** a configured browser end-to-end command exits unsuccessfully
- **THEN** the gate is reported as failed and references the captured evidence

#### Scenario: Failure is not downgraded
- **WHEN** a browser suite is configured and its run fails
- **THEN** the result remains a failure rather than being reported as setup-required

### Requirement: Browser automation server gated by host support

The system SHALL make a browser automation server available only when the host supports one and the project has a browser stack, and MUST NOT bundle, download, or install a browser driver of its own. Availability SHALL be produced by using a server the host already configures through its own MCP surface. The plugin MUST NOT write, enable, disable, or rewrite a server definition, and MUST register nothing when no browser server is configured.

#### Scenario: Server offered on a supporting host

- **WHEN** the host exposes browser automation and the project registers a browser stack
- **THEN** browser automation is made available so the model can drive the browser while HyperFlow records the evidence

#### Scenario: Server withheld

- **WHEN** the host does not expose browser automation, or the project has no browser stack
- **THEN** no browser automation is registered and the rest of the workflow is unaffected

#### Scenario: Configured server is used without being rewritten

- **WHEN** the host already configures a browser automation server and the project registers a browser stack
- **THEN** the plugin reports that server as the browser automation path and leaves its definition, command, and arguments unchanged

#### Scenario: No browser stack registers nothing

- **WHEN** the host supports MCP but the project registers no browser stack
- **THEN** no browser server is enabled by the plugin and the host's other MCP servers are left untouched

### Requirement: Browser capability is optional everywhere

No part of the workflow SHALL require browser automation: commands, gates, and release steps MUST operate with the capability absent.

#### Scenario: Workflow completes without browsers
- **WHEN** the full workflow runs on a project with no browser stack and no automation support from the host
- **THEN** every command and gate completes without requiring browser capability

#### Scenario: Absence is not a prerequisite
- **WHEN** no browser automation server is available
- **THEN** planning, implementation, verification, and release still proceed under their normal preconditions
