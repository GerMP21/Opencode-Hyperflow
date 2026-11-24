# asset-surface Specification

## Purpose

Defines the prompt assets a HyperFlow project receives — agents, command prompt bodies, and skills — which of them are installed versus packaged, and the metadata each must carry. This surfaced set is the product's user-facing behavior and the only inventory the project trusts.

## ADDED Requirements

### Requirement: Installed agent set matches the named agents
The installed bundle SHALL contain exactly the 16 agents named by the PRD, installed as agent files the host discovers, and MUST NOT omit a named agent or ship an agent the PRD does not name.

#### Scenario: Install produces the agent surface
- **WHEN** HyperFlow is installed into a project
- **THEN** the installed agents are the 16 named agents, with no omissions and no extras

#### Scenario: A named agent is absent
- **WHEN** the agent inventory omits a named agent such as `product-interviewer`
- **THEN** the inventory check fails and names the missing agent

### Requirement: Every command resolves to an existing agent
Every shipped command SHALL declare an owning agent, and that agent MUST exist in the installed bundle; a command that resolves to no agent MUST fail the inventory check rather than surface as a dangling command.

#### Scenario: Command routing is complete
- **WHEN** every shipped `/hf-*` command is checked against the installed agents
- **THEN** each command's declared agent exists, and the full set resolves without a dangling reference

#### Scenario: Recently added commands resolve
- **WHEN** the clarification, fuzz, and ship commands are inspected
- **THEN** they resolve to `product-interviewer`, `fuzz-smith`, and `release-guardian` respectively, each of which is installed

### Requirement: Skill set matches the named skills
The packaged skill set SHALL contain every skill the PRD names, and MAY contain additional skills only when the documentation declares them as project extensions. A packaged skill that the PRD does not name and the documentation does not declare as an extension MUST fail the inventory check.

#### Scenario: Skill inventory is compared
- **WHEN** the packaged skills are compared against the PRD's named skills
- **THEN** every PRD skill is present, and any additional skill is declared in the documentation as a project extension

#### Scenario: An unlisted skill is packaged
- **WHEN** a skill exists in the package but has neither a PRD counterpart nor a documented extension
- **THEN** the inventory check fails and names the unlisted skill

### Requirement: Agents installed, commands and skills packaged
Agent definitions SHALL be shipped as installed files, while command prompt bodies and skill content SHALL be packaged inside the plugin. A project MUST receive working commands and skills without those directories being installed.

#### Scenario: Install writes agents only
- **WHEN** HyperFlow is installed into a project
- **THEN** agent files appear under the project's agent directory, and no command or skill directories are required for those surfaces to work

#### Scenario: Plugin is the content source
- **WHEN** the plugin is removed from the configuration while installed agents remain
- **THEN** the slash commands and skills are no longer available, and the agent files are still present and unmodified

### Requirement: No scaffold markers or stub assets
No shipped asset SHALL contain a scaffold marker or a placeholder body; every agent, command, and skill MUST carry content sufficient to perform its declared responsibility.

#### Scenario: A stub survives into the bundle
- **WHEN** any shipped asset carries a scaffolded status, a "not implemented" marker, or a body that only restates its title
- **THEN** the inventory check fails and names the asset

#### Scenario: Filled content is accepted
- **WHEN** every shipped asset carries substantive guidance consistent with its declared responsibility
- **THEN** the inventory check passes with the expected counts

### Requirement: Automated inventory asserts the real surface
An automated inventory check SHALL assert the surfaced counts and names and MUST fail when any asset is missing, extra, or a stub. The check MUST NOT accept scaffold markers as evidence that an asset is complete.

#### Scenario: An asset is deleted
- **WHEN** an agent, command, or skill is removed from the shipped tree
- **THEN** the inventory check fails and reports the expected and actual counts

#### Scenario: An asset is added
- **WHEN** an asset is added that the PRD does not name
- **THEN** the inventory check fails and names the extra asset

### Requirement: Version and status metadata
Every shipped agent, command, and skill SHALL declare its identifier, a description, and a status other than scaffolded, and the package SHALL record the release version it shipped with so diagnostics can attribute an install.

#### Scenario: Metadata is incomplete
- **WHEN** a shipped asset lacks an identifier, a description, or a non-scaffold status
- **THEN** the inventory check fails and names the asset and the missing field

#### Scenario: Doctor attributes the install
- **WHEN** the doctor command reports the installed surface
- **THEN** it states the shipped release version together with the per-class counts, without inventing a count that differs from the inventory
