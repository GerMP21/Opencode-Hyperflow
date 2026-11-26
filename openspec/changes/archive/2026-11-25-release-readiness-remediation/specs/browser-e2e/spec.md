# Spec Delta

## MODIFIED Requirements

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
