# Spec Delta

## MODIFIED Requirements

### Requirement: Deployment denied in release

Deployment SHALL be denied while the workflow is in the release phase and in every other phase. No deploy command, deploy script invocation, composed command, tool-routed command, or deploy approval is permitted to result in a deployment; release is limited to generating CI and release artifacts, and a deploy attempt MUST be reported as out of scope. Denial SHALL be decided from the parsed operation (executable and subcommand), not from a substring match.

#### Scenario: Direct deploy attempt

- **WHEN** the model attempts a deploy command during the release phase
- **THEN** the deployment does not run and the report states that release produces artifacts only and never deploys

#### Scenario: Composed deploy attempt

- **WHEN** a deploy action is reached through a composed or indirect command rather than a literal deploy command
- **THEN** the deployment is denied in the same way, because denial is decided by the resolved action rather than by matching a substring

#### Scenario: Tool-routed deploy attempt

- **WHEN** a deploy-adjacent command is passed to a HyperFlow tool instead of the host's shell tool
- **THEN** the tool refuses the command and the deployment does not run

#### Scenario: Deploy approval does not enable deployment

- **WHEN** a deploy approval has been recorded
- **THEN** deployment still does not run and the recorded approval is reported as having no deployment effect

## ADDED Requirements

### Requirement: Command classification avoids false positives

A read-only command that merely mentions a deploy or migration word SHALL be classified as a read. Classification MUST inspect the executable and its subcommand, not any occurrence of a keyword in the arguments.

#### Scenario: Searching for the word deploy

- **WHEN** the model runs `rg deploy docs/`
- **THEN** the command is treated as a read and is not refused as a deployment

#### Scenario: Reading a migration document

- **WHEN** the model reads a file whose path contains `migration`
- **THEN** the operation is a read, not a migration
