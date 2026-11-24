# Proposal

## Why

HyperFlow installs 16 role-driven agents with no model assignment, so every agent
inherits the host's single default model. On the OpenCode Go subscription that
means 16 very different jobs — orchestration, spec writing, implementation,
security review, docs lookup — all run on one model, wasting cost on cheap work
and under-powering the work that needs judgment. Comparable agent suites solve
this with model presets (oh-my-opencode-slim's `presets` block), and HyperFlow
has no equivalent. Presets must be selected at install time, must stay editable
per agent, and must not destroy manual edits on upgrade.

## What Changes

- Add a preset catalog as versioned assets: `opencode-go` (default), `free`,
  and `none` (inherit the host default).
- `install --preset <name>` selects a preset. Omitting the flag uses the
  catalog's default; `--preset none` leaves every agent without a model.
- A preset entry is `{ "model": "<provider>/<id>", "variant": "<name>" }`.
  `variant` stays a separate field in the preset; the renderer composes the
  host's model reference from the two when it writes the agent file.
- The template renderer injects `model` into each installed agent's
  frontmatter. Source agent assets remain role-only and model-free, so a preset
  is one file, not 16 edits.
- The managed-file marker gains the selected `preset` and a content `hash`.
  Conflict resolution becomes conffile-aware: an unedited managed agent upgrades
  normally; an edited one is kept and the new version is staged as `<file>.new`;
  `--force` adopts the new version with a backup.
- `doctor` reports each agent's effective model and where it came from
  (`preset`, `override`, `inherit`), plus `edited-managed` and `drift` status.
- Per-agent override stays in the host configuration (`agents.<name>.model` in
  `opencode.json`); the installer does not write overrides.
- **BREAKING** (internal): installed agent files gain a `model` frontmatter field
  and a new marker shape, so the next install rewrites them. `TEMPLATE_VERSION`
  bumps accordingly.
- `docs/agents.md` gains `model`/`variant` in the frontmatter contract and
  documents presets and the edit-preservation policy.

Non-goals for this change:

- Runtime preset switching (`/preset`, session-bound presets).
- Writing per-agent model overrides into `opencode.json` from the installer.
- A prompt-override overlay/merge mechanism. Manual edits are preserved and
  staged, not merged; the overlay path is a documented future extension.

## Capabilities

### New Capabilities

- `agent-model-presets`: owns the preset catalog, install-time preset
  selection, how a preset becomes an agent's `model` frontmatter, the
  per-agent override boundary in `opencode.json`, edit-preservation for
  managed agent files, and the doctor's model/source reporting.

### Modified Capabilities

- None. `openspec/specs/` is empty; the in-flight `v1-parity-opencode-2`
  change still holds its `installer-cli` and `asset-surface` deltas. This change
  extends that surface but defines its behavior under the new capability so it
  does not edit another change's delta.

## Impact

- CLI: `src/cli.ts` (value option `preset`, help, install wiring).
- Installer: `src/installer/install.ts`, `template-renderer.ts`,
  `conflict-policy.ts`, `doctor.ts`, `src/cli/commands/doctor.ts`.
- Assets: new `src/assets/opencode/presets/*.json`; agent markdown sources
  unchanged.
- Docs: `docs/agents.md`, `README.md`.
- Tests: renderer injection, preset validation, conflict/marker behavior,
  doctor output, CLI parsing.
- Ordering: the in-flight `v1-parity-opencode-2` change owns the current
  `installer-cli`/`asset-surface` wording. Archiving it before starting
  implementation here avoids two deltas describing the same CLI surface.
