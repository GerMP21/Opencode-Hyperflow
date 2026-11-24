# agent-model-presets Specification

## Purpose

Defines how HyperFlow assigns a model to each installed agent through
install-time presets stored in the host configuration, including defaults,
per-agent overrides, ownership of written values across upgrades, and the
reporting that makes the assignment observable.

## Requirements

### Requirement: Preset catalog and default

The package SHALL ship a model preset catalog containing `opencode-go`,
`openai`, `free`, and `none`. The `opencode-go` preset MUST be the default used
when the installer is not given an explicit preset. The `none` preset MUST remove
every model value HyperFlow previously wrote so the host resolves the model.

#### Scenario: Default preset is applied

- **WHEN** the installer runs without a preset argument
- **THEN** the host configuration receives the models defined by `opencode-go`

#### Scenario: None preset restores host resolution

- **WHEN** the installer runs with the `none` preset
- **THEN** the model values HyperFlow wrote are removed and primaries use the session model while subagents inherit their parent's model

#### Scenario: Catalog is discoverable

- **WHEN** the available presets are requested or an unknown preset is rejected
- **THEN** the response names `opencode-go`, `openai`, `free`, and `none`

### Requirement: Install-time preset selection

The install command SHALL accept a preset selector. A valid selector MUST apply
that preset; an unknown selector MUST fail with a non-zero exit and name the
available presets, writing no files.

#### Scenario: Named preset is applied

- **WHEN** install runs with the `free` preset
- **THEN** the host configuration receives the models defined by `free`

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
from those two values when it writes the host configuration, and MUST NOT
require the preset author to encode the variant inside the model identifier.

#### Scenario: Variant is composed for the host

- **WHEN** a preset entry declares a model and a variant
- **THEN** the host configuration receives the model reference that selects both

#### Scenario: Variant is optional

- **WHEN** a preset entry declares only a model
- **THEN** the host configuration receives that model without a variant selector

### Requirement: Model is applied to host configuration

The installer SHALL write the selected model for each agent under the host
configuration's agent model field. Installed agent files and packaged agent
sources MUST NOT declare a model. Re-running the installer with a different
preset MUST change the models in the host configuration.

#### Scenario: Install writes the config model

- **WHEN** an agent is installed under a preset
- **THEN** the host configuration declares that agent's preset model and the agent file is written without a model

#### Scenario: Sources and installed files stay model-free

- **WHEN** the packaged sources or the installed agent files are inspected
- **THEN** none of them declares a model

#### Scenario: Preset change updates config

- **WHEN** install runs again with a different preset
- **THEN** the host configuration carries the new preset's models

### Requirement: Per-agent override is a host config value

A project SHALL be able to override one agent's model by setting that agent's
model in the host configuration. The installer MUST write preset models as
defaults, MUST preserve a value it did not write, and MUST update a value it
previously wrote when the preset changes. A value written by HyperFlow that the
user changes MUST become an override and survive later installs.

#### Scenario: User value survives reinstall

- **WHEN** the user changes one agent's model after an install and the installer runs again
- **THEN** the user's value is kept and is not replaced by the preset model

#### Scenario: Owned value follows the preset

- **WHEN** an agent's model was written by HyperFlow and the user has not changed it
- **THEN** the next install updates it to the selected preset's model

#### Scenario: First run respects existing values

- **WHEN** the installer finds a config model it has no record of writing
- **THEN** it treats the value as a user override and leaves it unchanged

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

HyperFlow SHALL record the selected preset and the exact model values it wrote
in its own project state, not in the agent files. Switching presets MUST update
the values HyperFlow owns and MUST leave user overrides untouched; re-applying
the same preset to unchanged values MUST be a no-op.

#### Scenario: Preset switch updates owned values

- **WHEN** install applies a preset different from the recorded one
- **THEN** every model value HyperFlow owns is updated and user overrides are left as they are

#### Scenario: Same preset is idempotent

- **WHEN** install re-applies the recorded preset and no owned value changed
- **THEN** the configuration is not rewritten

#### Scenario: Record is the ownership source

- **WHEN** HyperFlow state records a model value that differs from the current configuration value
- **THEN** the difference is treated as a user override, not as drift to correct

### Requirement: Doctor reports effective models

The doctor SHALL report, for every installed agent, its effective model and the
source of that choice — preset, configuration override, or host default — and
MUST flag an agent whose installed content was edited away from what HyperFlow
wrote.

#### Scenario: Effective model and source are reported

- **WHEN** doctor runs on an installed project
- **THEN** each agent is listed with its effective model and whether it came from the preset, an override, or the host default

#### Scenario: Edited agent is flagged

- **WHEN** an installed agent's content differs from what HyperFlow wrote
- **THEN** doctor reports the agent as edited

### Requirement: Documentation covers presets and ownership

Public documentation SHALL describe preset selection, the model's location in
the host configuration, the override boundary, and what happens to a
hand-edited agent file and to a user-changed model on upgrade.

#### Scenario: Presets are documented

- **WHEN** installation documentation is read
- **THEN** it explains how to select a preset, where the models are written, how to override one agent, and what survives an upgrade
