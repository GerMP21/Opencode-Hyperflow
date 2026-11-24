# Proposal

## Why

HyperFlow installs 16 role-driven agents with no model assignment, so every agent
inherits the host's single default model. On the OpenCode Go subscription that
means 16 very different jobs — orchestration, spec writing, implementation,
security review, docs lookup — all run on one model, wasting cost on cheap work
and under-powering the work that needs judgment. Comparable agent suites solve
this with model presets (oh-my-opencode-slim's `presets` block), and HyperFlow
has no equivalent. Presets must be selected at install time, must stay editable
per agent through the host configuration, and must not destroy manual edits on
upgrade.

Verification on the OpenCode 2.3.0 host changed the storage decision: a `model`
in an agent file's frontmatter overrides `agents.<name>.model` in the config, in
every config form. Baking the model into the file would make a user override
impossible, so the preset is written to the host configuration and agent files
stay model-free.

## What Changes

- Add a preset catalog as versioned assets: `opencode-go` (default), `openai`,
  `free`, and `none` (remove the values HyperFlow wrote; host resolution
  applies).
- `install --preset <name>` selects a preset. Omitting the flag uses the
  catalog's default.
- A preset entry is `{ "model": "<provider>/<id>", "variant": "<name>" }`.
  `variant` stays a separate field in the preset; the installer composes the
  host's `provider/id#variant` reference when it writes the config.
- The installer writes each agent's model under `agents.<name>.model` in the
  project `opencode.json`, preserving comments and unrelated keys. Installed
  agent files and packaged sources remain model-free.
- Add an ownership record (`.hyperflow/agent-models.json`) with the selected
  preset and the exact values HyperFlow wrote. A value HyperFlow wrote is
  updated on preset change; a value it did not write is a user override and is
  preserved.
- The managed-file marker gains a content digest (and drops no other field).
  Conflict resolution becomes conffile-aware: an unedited managed agent upgrades
  normally; an edited one is kept and the new version is staged as `<file>.new`;
  `--force` adopts the new version with a backup.
- `doctor` reports each agent's effective model and where it came from
  (`preset`, `override`, `inherit`), plus `edited-managed` status.
- **BREAKING** (internal): the marker shape changes, so the next install
  rewrites agent files and `TEMPLATE_VERSION` bumps. The agent file contract
  stops carrying a model; models move to the host config.
- `docs/agents.md` documents that models are assigned through the host config,
  and the install docs cover presets, overrides, and edit preservation.

Non-goals for this change:

- Runtime preset switching (`/preset`, session-bound presets).
- Writing models into agent frontmatter.
- A prompt-override overlay/merge mechanism. Manual edits are preserved and
  staged, not merged; the overlay path is a documented future extension.

## Capabilities

### New Capabilities

- `agent-model-presets`: owns the preset catalog, install-time selection, how a
  preset becomes an agent's model in the host configuration, the ownership rules
  that separate defaults from overrides, edit preservation for managed agent
  files, and the doctor's model/source reporting.

### Modified Capabilities

- None. `openspec/specs/` is empty; the in-flight `v1-parity-opencode-2` change
  still holds its `installer-cli` and `asset-surface` deltas. This change
  extends that surface but defines its behavior under the new capability so it
  does not edit another change's delta.

## Impact

- CLI: `src/cli.ts` (value option `preset`, help, install wiring).
- Installer: `src/installer/install.ts`, `template-renderer.ts` (marker only),
  `config-merge.ts` (agent model merge), `conflict-policy.ts`, `doctor.ts`,
  `src/cli/commands/doctor.ts`, `uninstall.ts`.
- State: new `.hyperflow/agent-models.json` ownership record.
- Assets: new `src/assets/opencode/presets/*.json`; agent markdown sources
  unchanged.
- Docs: `docs/agents.md`, `README.md`.
- Tests: config merge, renderer marker, conflict behavior, ownership rules,
  doctor output, CLI parsing, end-to-end install.
- Ordering: the in-flight `v1-parity-opencode-2` change owns the current
  `installer-cli`/`asset-surface` wording. Archiving it before starting
  implementation here avoids two deltas describing the same CLI surface.
