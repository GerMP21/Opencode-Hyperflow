# Spec Delta

## ADDED Requirements

### Requirement: Shipped-state pages describe the current release

A page that describes shipped behavior SHALL NOT claim the package lacks a capability it ships, and MUST NOT carry a "Not yet shipped" marker or a V1-era released-state table for a capability the current package provides. The "Current shipped state" section MUST match the code and the installed surface.

#### Scenario: Architecture page matches the plugin

- **WHEN** the architecture page's shipped-state section is read
- **THEN** it describes the OpenCode 2 `Plugin.define` registration, the 42-entry tool registry, and the 21 registered commands

#### Scenario: Stale target marker is rejected

- **WHEN** a page that describes shipped behavior contains "Not yet shipped" or a V1 wrapper claim
- **THEN** the documentation check fails and names the page and the claim

### Requirement: Documentation links resolve

Every relative link in the README, guides, and examples SHALL resolve to an existing file or anchor. A link to a change or artifact that has been archived or removed MUST be updated to its current location.

#### Scenario: Archived change link

- **WHEN** the README links to the `v1-parity-opencode-2` change
- **THEN** the link resolves to its archived path or the release record, not to a missing directory

#### Scenario: Broken link blocks the check

- **WHEN** a relative link points at no file
- **THEN** the documentation check fails and names the source page and target

### Requirement: Schema documentation matches the schema version

The schemas page SHALL state the `CURRENT_SCHEMA_VERSION` the code writes and the actual location of workspace data. It MUST NOT describe a state field, approval-kind name, or version that the code does not implement.

#### Scenario: State version is current

- **WHEN** `docs/schemas.md` states the state version
- **THEN** it equals `CURRENT_SCHEMA_VERSION`, and the workspace is documented as `.hyperflow/workspace.json` when that is how it is stored

#### Scenario: Approval kind is real

- **WHEN** the page lists an approval kind
- **THEN** the name is one of the ten `ApprovalKindSchema` values, including `replan`

#### Scenario: Version drift is caught

- **WHEN** the documented state version differs from the code constant
- **THEN** the documentation check fails and names both values
