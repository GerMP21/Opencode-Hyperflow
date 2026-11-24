# Design

## Context

See `proposal.md` for motivation and `specs/agent-model-presets/spec.md` for the
behavior contract. Constraints that shape the approach:

- The installer writes agent files because the host agent API cannot add agents.
  Agent sources are model-free today and the managed marker is
  `<!-- hyperflow-managed version=N -->`.
- `decideFileConflict` classifies by marker version only, so it cannot tell an
  intact managed file from a hand-edited one.
- Verified on the OpenCode 2.3.0 host (`evidence/host-model-resolution.md`):
  - A `model` in an agent's frontmatter **overrides** `agents.<name>.model` in
    `opencode.json`, in every config form. Config only fills an unset model.
  - `model: provider/id#variant` is parsed correctly; variant is a separate
    concept in the host model reference.
  - Config order is root `opencode.json` → `.opencode/opencode.json[c]` (nested
    wins). `config.json` and `.opencode/config.json` are not read.
  - A project agent file shadows a global agent file with the same id.

The first fact is why the model lives in config, not in the agent file: if it
were baked into the file, the user could never override it.

Pipeline today:

```
readAssets -> renderTemplateAssets -> withManagedMarker -> decideFileConflict -> write
```

## Goals / Non-Goals

**Goals:**

- One preset file selects models for all installed agents; agent files stay
  model-free.
- `model` and `variant` stay separate at the authoring layer and become the
  host's `provider/id#variant` reference in the config.
- A user can override one agent in the host config without editing a managed
  file, and the override survives reinstalls.
- Upgrading never destroys a hand-edited prompt file.
- Doctor can answer "which model is each agent actually using, and why".

**Non-Goals:**

- Runtime preset switching or session-bound presets.
- Prompt text merging; a prompt-override overlay is a later extension.
- Migrating the agents' legacy `temperature`/`permission` frontmatter to the v2
  shape. That belongs to the host-parity work.

## Decisions

### D1: Presets are versioned JSON assets

`src/assets/opencode/presets/<name>.json`, validated with a strict schema,
read by the installer. `{ name, description, agents: { "<agent>": { model,
variant? } } }`. A TypeScript map was rejected because adding a preset should
not require a code change.

### D2: Apply the preset to host configuration, not frontmatter

The installer merges `agents.<name>.model` (composed as `model#variant`) into the
project `opencode.json`, and installs agent files without a model. Baked
frontmatter was the original design and was rejected after verification: the
file wins over config, so a baked model cannot be overridden.

- Alternative: keep frontmatter and put overrides in a HyperFlow-owned file
  merged at install time. Rejected because the user explicitly wants the
  override in the host config and because it needs a reinstall to apply.
- Alternative: two config layers (preset in root, overrides in nested). Rejected
  because editing the natural root file would be silently overwritten.

### D3: Marker carries a content digest, not the preset

Marker becomes `<!-- hyperflow-managed version=<n> hash=<digest> -->`, digesting
the file with the marker line removed. Preset identity lives in the ownership
record, because the file no longer depends on the preset. Conflict resolution
uses the digest to distinguish intact from edited managed files.

- Alternative: version-only marker (today). Rejected — cannot distinguish edits
  from version skew, so upgrades either clobber edits or block safe updates.
- Alternative: three-way merge. Rejected for v1 — agents are prose; automatic
  merge produces incoherent prompts and semantic conflicts. A staged `.new`
  plus `diff` gives the user the same information without inventing a merge.

### D4: Variant is composed, not embedded

The preset author writes `{ "model": "opencode-go/qwen4-max", "variant": "high" }`.
The installer writes `"opencode-go/qwen4-max#high"` in the config. A preset
without a variant writes the base id. Verified on the host: `#variant` is the
accepted form in a model reference.

### D5: Ownership record makes defaults and overrides distinguishable

`.hyperflow/agent-models.json` records the preset and the exact values HyperFlow
last wrote:

```json
{ "version": 1, "preset": "opencode-go",
  "agents": { "build-engineer": { "model": "opencode-go/deepseek-v4.1-flash", "variant": "high" } } }
```

Merge rules per agent, evaluated against the current config value:

| Current config value | Recorded value | Action |
|---|---|---|
| absent | any | write preset, record |
| equals recorded | equals recorded | update to preset, record |
| differs from recorded | present | keep (user override), do not record |
| present | absent (first run) | keep (user override), do not record |
| any | any, preset `none` | remove only if it equals recorded; keep otherwise |

Losing the record is safe: every existing value becomes a user override and is
preserved. The record is the only new state; without it there is no way to tell
"our value from last install" from "the user's value".

### D6: `opencode-go` is the default; `none` is the escape hatch

Installing with no flag applies the curated subscription mapping. `none` removes
only the values HyperFlow owns, so host resolution returns. An unknown preset
fails the install with the catalog listed and writes nothing.

### D7: Preset coverage is exhaustive

The preset must name every installed agent exactly once and nothing else. A
missing or unknown agent fails the install before any write, turning an
incomplete preset into a loud inventory error.

### D8: Extend the comment-preserving config merge

`config-merge.ts` already scans the top-level object and edits text spans without
re-serialising. Add agent-model support on the same primitives: locate the
`agents` property, locate or create the agent object, set/remove its `model`
property, and add the `agents` property when absent. Validate by parsing after
the edit, as the plugin registration path does. No JSONC parser dependency.

## Risks / Trade-offs

- **Two write surfaces (agent files + config)** → one install result reports both;
  config writes use the same backup path as plugin registration.
- **Ownership record can drift from the config** → safe by construction: a
  mismatch is treated as a user override, never auto-corrected.
- **Digest is byte-exact** → a trailing newline counts as an edit. Failure mode is
  conservative (preserve + stage), never a clobber.
- **Config merge complexity** → covered by table-driven tests for set, update,
  remove, missing `agents`, comments, and multiline formatting.
- **First upgrade rewrites agent files** (marker shape) and writes config models;
  backups are written and every path is reported.
- **Prompt edits drift from the package** → doctor flags `edited-managed`; the
  user can diff against `.new` or `--force` to adopt.

## Migration Plan

1. Bump `TEMPLATE_VERSION` to 2 for the marker shape.
2. Ship `opencode-go`, `free`, `none`; default to `opencode-go`.
3. Re-running install upgrades v1 managed agents with backups and writes the
   preset models into config. Existing config models with no record are kept as
   user overrides.
4. Rollback: `install --preset none` removes owned model values; uninstall
   removes owned values and the record, and leaves user overrides.

## Open Questions

None. The host behaviors that shaped D2 and D5 are verified in the evidence note.
