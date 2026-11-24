# Spec Delta

## Purpose

Defines how HyperFlow assigns a model to each installed agent: the preset
catalog, install-time selection, per-agent overrides, edit preservation across
upgrades, and the model reporting that makes the assignment observable.

## ADDED Requirements

### Requirement: Preset catalog and default

The package SHALL ship a model preset catalog containing `opencode-go`, `free`,
and `none`. The `opencode-go` preset MUST be the default used when the installer
is not given an explicit preset. The `none` preset MUST leave every installed
agent without a model so the host resolves it.

#### Scenario: Default preset is applied

- **WHEN** the installer runs without a preset argument
- **THEN** the agents receive the models defined by `opencode-go`

#### Scenario: None preset inherits the host model

- **WHEN** the installer runs with the `none` preset
- **THEN** no installed agent carries a model field, and primaries use the session model while subagents inherit their parent's model

#### Scenario: Catalog is discoverable

- **WHEN** the available presets are requested or an unknown preset is rejected
- **THEN** the response names `opencode-go`, `free`, and `none`

### Requirement: Install-time preset selection

The install command SHALL accept a preset selector. A valid selector MUST apply
that preset; an unknown selector MUST fail with a non-zero exit and name the
available presets, writing no files.

#### Scenario: Named preset is applied

- **WHEN** install runs with the `free` preset
- **THEN** the installed agents carry the models defined by `free`

#### Scenario: Unknown preset is rejected

- **WHEN** install runs with a preset name that is not in the catalog
- **THEN** it exits non-zero, lists the available presets, and leaves the project unchanged

#### Scenario: Dry run reports preset output

- **WHEN** install runs with a preset selector and dry-run enabled
- **THEN** it reports the preset and the model each agent would receive without writing files

### Requirement: Preset covers every installed agent

A preset MUST define a model for every agent in the installed inventory and MUST
NOT reference an agent that is not installed. A preset that omits an installed
agent or names an unknown agent MUST fail the install rather than fall back to a
silent default.

#### Scenario: Complete preset passes

- **WHEN** every installed agent appears exactly once in the selected preset
- **THEN** the install proceeds

#### Scenario: Missing agent fails

- **WHEN** the selected preset omits an installed agent
- **THEN** the install fails and names the missing agent

#### Scenario: Unknown agent fails

- **WHEN** the selected preset names an agent that is not in the installed inventory
- **THEN** the install fails and names the unknown entry

### Requirement: Model and variant remain distinct

A preset entry SHALL declare a model reference and MAY declare a variant as a
separate value. The installer MUST compose the host's accepted model reference
from those two values when it writes an agent, and MUST NOT require the preset
author to encode the variant inside the model identifier.

#### Scenario: Variant is composed for the host

- **WHEN** a preset entry declares a model and a variant
- **THEN** the installed agent carries the host's model reference that selects both

#### Scenario: Variant is optional

- **WHEN** a preset entry declares only a model
- **THEN** the installed agent carries that model without a variant selector

### Requirement: Model is applied to installed agent frontmatter

Installed agent files SHALL carry the selected model in their frontmatter. The
source agent assets MUST remain model-free so a preset is the only place model
choice is recorded, and re-running the installer with a different preset MUST
change the installed agents' models.

#### Scenario: Install writes the model

- **WHEN** an agent is installed under a preset
- **THEN** its frontmatter contains the preset's model and the agent is otherwise unchanged

#### Scenario: Source assets stay model-free

- **WHEN** the packaged agent sources are inspected
- **THEN** none of them declares a model

### Requirement: Per-agent override boundary

A project SHALL be able to override one agent's model through the host
configuration without changing the preset. The installer MUST NOT write those
overrides itself, and the effective model for an agent MUST be the override when
present, otherwise the preset model, otherwise the host default.

#### Scenario: Override wins over preset

- **WHEN** the host configuration declares a model for an installed agent
- **THEN** that model is effective for the agent and the preset model is superseded

#### Scenario: Installer leaves overrides alone

- **WHEN** the installer runs over a project whose configuration declares agent model overrides
- **THEN** those entries are neither added, rewritten, nor removed

### Requirement: Manual edits survive upgrades

The installer SHALL preserve an installed agent file that a user has edited. An
edited managed file MUST be left in place, the incoming version MUST be written
beside it with a distinct name, and the run MUST report that the file was kept
and where the new version is staged. An unedited managed file MUST be upgraded
without staging.

#### Scenario: Edited managed file is preserved

- **WHEN** install runs over a managed agent file whose content differs from what HyperFlow wrote
- **THEN** the file is kept as written, the new version is staged separately, and the run reports both

#### Scenario: Unedited managed file upgrades

- **WHEN** install runs over a managed agent file whose content matches what HyperFlow wrote
- **THEN** the file is upgraded to the incoming version and the previous content is backed up

#### Scenario: Force adopts the incoming version

- **WHEN** install runs with the force option over an edited managed file
- **THEN** the incoming version replaces the file and the edited content is retained as a backup

#### Scenario: Unmanaged file still conflicts

- **WHEN** install finds an agent file that HyperFlow did not write
- **THEN** it refuses to overwrite without the force option

### Requirement: Preset identity is recorded and switchable

Each managed agent file SHALL record the preset that produced it and a digest of
its managed content. Switching to a different preset MUST rewrite managed files
with a backup, and re-applying the same preset and version MUST be a no-op.

#### Scenario: Preset switch rewrites

- **WHEN** install applies a preset different from the one recorded on a managed agent file
- **THEN** the file is rewritten with the new preset's model and the previous content is backed up

#### Scenario: Same preset is idempotent

- **WHEN** install re-applies the preset already recorded on an unedited managed file
- **THEN** the file is not rewritten

### Requirement: Doctor reports effective models

The doctor SHALL report, for every installed agent, its effective model and the
source of that choice — preset, configuration override, or host default — and
MUST flag an agent whose installed content was edited away from its preset.

#### Scenario: Effective model and source are reported

- **WHEN** doctor runs on an installed project
- **THEN** each agent is listed with its effective model and whether it came from the preset, an override, or the host default

#### Scenario: Edited agent is flagged

- **WHEN** an installed agent's content differs from the preset-derived content and no override explains it
- **THEN** doctor reports the agent as edited or drifting

### Requirement: Frontmatter contract documents model assignment

The agent frontmatter contract SHALL document the model field and the separate
variant, and the public documentation MUST describe preset selection, the
override boundary, and the edit-preservation behavior.

#### Scenario: Contract lists model fields

- **WHEN** the agent frontmatter contract is read
- **THEN** it documents the model field and the variant as part of the installed agent shape

#### Scenario: Presets are documented

- **WHEN** installation documentation is read
- **THEN** it explains how to select a preset, override a single agent, and what happens to a hand-edited agent on upgrade
