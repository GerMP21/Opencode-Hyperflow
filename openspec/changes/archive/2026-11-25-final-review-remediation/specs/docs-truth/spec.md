# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Unreleased notes record merged behavior changes

The unreleased section of the changelog SHALL record every behavior change merged into the tree before the next release, so the release notes are not assembled from memory.

#### Scenario: A behavior change is recorded

- **WHEN** a change alters approval, verification, or release behavior
- **THEN** the unreleased section names the behavior and its effect on the user

#### Scenario: Release promotion

- **WHEN** the unreleased section is promoted to a version
- **THEN** the entries move with it and the section is not lost
