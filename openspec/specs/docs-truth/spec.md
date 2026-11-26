# docs-truth Specification

## Purpose

Defines the truthfulness contract for the project's documentation: what the README, guides, and release history are allowed to claim about the shipped system, and how a false claim is caught and retired. Docs are treated as part of the product surface, not as commentary.

## Requirements

### Requirement: Counts match the installed set

Every document that states an asset count — agents, commands, skills, tools, or plugins — SHALL state the number the shipped installer actually installs. The documentation check MUST derive each count from the shipped registry or asset tree rather than a hardcoded literal, and MUST check the identifiers the documents name, including quality-gate identifiers and documented command-line flags, not only row totals. A count or identifier that diverges from the shipped set MUST fail the check rather than pass silently.

#### Scenario: Agent count is exactly what installs

- **WHEN** the shipped installer installs a number of agents
- **THEN** the README and every guide that names an agent count state that same number

#### Scenario: Drift is caught

- **WHEN** a document states a command, skill, tool, or plugin count that differs from the installed set
- **THEN** the documentation check fails and names the document, the claimed value, and the measured value

#### Scenario: Gate identifier drift is caught

- **WHEN** a document names a quality gate that the code does not evaluate, or omits one it does
- **THEN** the documentation check fails and names the document and the unmatched identifier

### Requirement: No phantom artifacts or fields
No document SHALL describe a command, tool, agent, skill, task field, script, file, or configuration path that the shipped system does not provide. A claim about a field that no schema contains, a file no code creates, or a script no manifest defines MUST be removed or corrected. A descriptor that states the contents of a file the installer seeds MUST state the count the installer actually seeds.

#### Scenario: Undefined script referenced
- **WHEN** a document tells the reader to run a package script that the package manifest does not define
- **THEN** the documentation check fails and reports the missing script

#### Scenario: Schema field invented
- **WHEN** a document describes a task field that appears in no schema
- **THEN** the documentation check fails and names the document and the absent field

#### Scenario: Missing referenced files
- **WHEN** a document links to a license or changelog file that does not exist
- **THEN** the check fails, and the link is removed or the file is created

#### Scenario: Seeded file descriptor is wrong
- **WHEN** a page describes the contents of a seeded file with a count that differs from what the installer writes
- **THEN** the documentation check fails and names the page and both counts

### Requirement: Documented behavior matches shipped behavior
Documentation SHALL attribute each command to the agent that actually serves it and SHALL describe only behavior the implementation provides, including supported integrations, release-notes sources, and the phases from which a command may be invoked.

#### Scenario: Ship command ownership
- **WHEN** the command reference describes the ship command
- **THEN** it names the release-guardian agent as the owner rather than the reviewer agent

#### Scenario: Unsupported integration removed
- **WHEN** a document advertises a CI provider or a release-notes source the implementation does not support
- **THEN** that claim is removed or marked unsupported rather than presented as available

#### Scenario: Entry phases match the transition table

- **WHEN** the command reference states the phases a command may enter from
- **THEN** every stated phase is accepted by the transition table, and a phase the table accepts is not presented as refused

### Requirement: False completion claims are retracted
A document that asserted completion of work that was never implemented MUST be retracted rather than quietly corrected. Retraction SHALL mark the document as historical or superseded and SHALL name the claims that are not true.

#### Scenario: Completion document withdrawn
- **WHEN** a document states that the project is complete and claims files that do not exist
- **THEN** it is stamped as retracted, names the nonexistent files and the unsupported test count, and is no longer presented as current status

#### Scenario: History is not rewritten
- **WHEN** a false claim is retracted
- **THEN** the original claim remains visible in the retracted record together with the correction, rather than being deleted without trace

### Requirement: Release history maintained

The repository SHALL maintain a release history that records each shipped version, its date, and the changes it contains, and each release MUST add its entry before the version is published. The entry for the current version MUST describe the shipped contract: a schema version, tool count, or completion claim in it MUST match the code, and an already-shipped version MUST NOT be described in the future tense.

#### Scenario: Current version is recorded

- **WHEN** the release history is read
- **THEN** it contains an entry for the version in the package manifest, with a date and the changes shipped in it

#### Scenario: Unrecorded release blocks publication

- **WHEN** the package version has no matching release-history entry
- **THEN** the release check fails and names the missing version

#### Scenario: Changelog contradicts the shipped schema

- **WHEN** the entry for the current version names a schema version other than the one the code writes
- **THEN** the documentation check fails and names both versions

#### Scenario: Changelog contradicts the shipped tool count

- **WHEN** the entry for the current version states a tool total that differs from the registry
- **THEN** the documentation check fails and names the registry count

#### Scenario: Shipped work is described as future work

- **WHEN** the entry for the current version says its content is planned, will contain, or will be built
- **THEN** the documentation check fails, because the version has already shipped

### Requirement: Documented install path is executable

Installation, upgrade, and troubleshooting instructions SHALL match what the installer and the host actually do. Every documented command, flag, and resulting path MUST be reproducible as written, and instructions for behavior the installer does not perform MUST be removed. The install path MUST include adding the implementation package as a project dependency before the installer registers the plugin directory. Every flag a document presents as supported MUST be accepted by the command-line parser.

#### Scenario: Following the README reproduces the documented tree

- **WHEN** a reader follows the documented install steps in a clean repository
- **THEN** the resulting files and directories are the ones the documentation lists, with none extra and none missing, and the installed plugin entry imports successfully

#### Scenario: Documented path is never created

- **WHEN** a document claims the installer creates a specific package file inside the OpenCode directory
- **THEN** that claim is removed or corrected, because no install path creates it

#### Scenario: Package step is missing

- **WHEN** a reader runs the installer without adding the package dependency
- **THEN** the installer refuses and names the missing step

#### Scenario: Documented flag is rejected by the parser

- **WHEN** a document presents a command-line flag the parser does not accept
- **THEN** the documentation check fails and names the page, the command, and the flag

### Requirement: Documented configuration is the written configuration
Documentation SHALL show the configuration the installer writes and the host reads, including the plugin key and the local plugin path form. Where the supported host version changes either, the documentation MUST state the supported form and label the older form as legacy.

#### Scenario: Plugin key shown correctly
- **WHEN** the configuration section is read
- **THEN** it shows the current plugin key with a directory path value, matching the file the installer writes

#### Scenario: Legacy form is labelled
- **WHEN** documentation mentions the older singular plugin key
- **THEN** it labels it as legacy and states that the current host requires the newer form

### Requirement: Minimum supported host version stated
Documentation SHALL state the minimum OpenCode host version the release supports and that earlier major versions are unsupported, both in the installation instructions and in user-visible package metadata.

#### Scenario: Minimum version is discoverable
- **WHEN** a user reads the installation instructions or the package metadata
- **THEN** the minimum supported host version is stated and earlier major versions are marked unsupported

#### Scenario: Unsupported host is told
- **WHEN** the plugin is used on a host older than the stated minimum
- **THEN** the user receives a message naming the minimum supported version and that the older host is not supported

### Requirement: Supported and unsupported are distinguished
Documentation SHALL distinguish features that are fully supported, features that are optional and need extra setup, and features that are scaffolded or unsupported. An unsupported or scaffolded feature MUST NOT be presented as working.

#### Scenario: Optional feature labelled
- **WHEN** a document describes browser end-to-end testing
- **THEN** it states that the feature is optional, requires an external browser tool to be registered, and gates its evidence rather than running it by default

#### Scenario: Out-of-scope format labelled
- **WHEN** a document covers PRD ingestion
- **THEN** it states that non-markdown sources are out of scope for this release rather than implying they are supported

#### Scenario: Scaffolded work is marked
- **WHEN** an artifact ships as a stub or placeholder
- **THEN** the documentation marks it as scaffolded and does not count it toward a supported capability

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

### Requirement: Unreleased notes record merged behavior changes

The unreleased section of the changelog SHALL record every behavior change merged into the tree before the next release, so the release notes are not assembled from memory.

#### Scenario: A behavior change is recorded

- **WHEN** a change alters approval, verification, or release behavior
- **THEN** the unreleased section names the behavior and its effect on the user

#### Scenario: Release promotion

- **WHEN** the unreleased section is promoted to a version
- **THEN** the entries move with it and the section is not lost
