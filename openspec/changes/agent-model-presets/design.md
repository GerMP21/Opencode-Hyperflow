# Design

## Context

See `proposal.md` for motivation and `specs/agent-model-presets/spec.md` for the
behavior contract. The constraints that shape the approach:

- The installer's agent surface is files. `renderTemplateAssets` reads
  `src/assets/opencode/agents/*.md` and writes them to `.opencode/agents/`; the
  host's agent API can list, get, update and remove agents but cannot add one,
  so the installer must write the files.
- Agent sources are currently model-free and the managed marker is only
  `<!-- hyperflow-managed version=N -->`.
- `decideFileConflict` classifies by marker version: unmanaged files conflict,
  older managed files are overwritten, same/newer managed files conflict unless
  forced. It cannot tell an intact managed file from a hand-edited one.
- On the OpenCode 2 host (docs: `/docs/agents`), agent frontmatter accepts the
  same fields as a config entry. `model` takes `provider/model` with an optional
  `#variant` suffix (JSONC also accepts `{providerID, model, variant}`).
  Agent definitions merge in configuration order with later scalars replacing
  earlier ones. A subagent with no model inherits its parent session's model.

Pipeline today:

```
readAssets -> renderTemplateAssets -> withManagedMarker -> decideFileConflict -> write
```

## Goals / Non-Goals

**Goals:**

- One preset file selects models for all installed agents; sources stay
  role-only.
- `model` and `variant` remain separate at the authoring layer and become the
  host's `provider/model#variant` reference at render time.
- A user can override one agent in host config without touching the preset or
  the installed file.
- Upgrading never destroys a hand-edited managed agent.
- Doctor can answer "which model is each agent actually using, and why".

**Non-Goals:**

- Runtime preset switching or session-bound presets.
- Installer-written overrides in `opencode.json`.
- Prompt text merging; a prompt-override overlay is a later extension.
- Migrating the agents' legacy `temperature`/`permission` frontmatter to the v2
  `permissions`/request shape. That belongs to the host-parity work.

## Decisions

### D1: Presets are versioned JSON assets

`src/assets/opencode/presets/<name>.json`, validated with a strict schema,
read by the installer.

- Alternative: a TypeScript map. Rejected — adding a preset should not require
  a code change or recompilation, and the asset pipeline already exists.
- Alternative: read presets from the user's `~/.config`. Rejected — presets are
  the product's curated starting points; user overrides are per-agent config.

Shape: `{ name, description, agents: { "<agent>": { model, variant? } } }`.
`variant` stays a separate key; the loader never parses it out of `model`.

### D2: Apply the preset at render time

`renderTemplateAssets` gains the resolved preset and injects `model` (composed
as `model#variant`) into each agent's frontmatter before the managed marker is
added. Source `.md` files are not edited.

- Alternative: bake models into the source assets. Rejected — every preset would
  duplicate 16 prompts.
- Alternative: write only host config. Rejected — it contradicts the file-based
  agent surface and would need 16 config keys plus cleanup on uninstall.

### D3: Marker records preset and content digest

New marker: `<!-- hyperflow-managed version=<n> preset=<name> hash=<digest> -->`,
where the digest covers the frontmatter and body with the marker line removed.
Conflict resolution becomes:

```
unmanaged file                         -> conflict (unless --force)
managed, digest matches
   same preset + same version          -> skip
   different preset or older version   -> overwrite + backup
managed, digest differs (edited)
   any preset/version                  -> keep file, stage <file>.new
   --force                             -> overwrite + backup
```

- Alternative: version-only marker (today). Rejected — cannot distinguish edits
  from version skew, so it either clobbers edits or blocks safe upgrades.
- Alternative: three-way merge against the last installed copy. Rejected for
  v1 — agents are prose; an automatic merge produces incoherent prompts and a
  conflict marker inside an agent fails semantically, not syntactically. A
  staged `.new` plus a `diff` command gives the user the same information.

Migration nuance: a v1 managed file has no digest. Treat it as "unverifiable but
managed": upgrade it with a backup, and say so in the run output. Pre-upgrade
edits remain recoverable from the `.bak`, which is the strongest guarantee
available without inventing a digest for content we no longer have.

### D4: Variant is composed, not embedded

The preset author writes `{ "model": "opencode-go/qwen4-max", "variant": "high" }`.
The renderer writes `model: opencode-go/qwen4-max#high`. A preset without a
variant writes the base id. The host documents the `#variant` form, so this is
the canonical serialization for markdown agents; the JSONC expanded form is
only relevant if a future change writes config entries.

### D5: Overrides are passive host config

The documented override is `agents.<name>.model` (and `variant`) in
`opencode.json`. The installer neither writes nor removes it. Effective model is
override → preset → host resolution.

The one assumption to prove: that a config `agents` entry outranks the
installed file's frontmatter under the host's merge order. The docs define the
merge order but not file-vs-config explicitly. This is a fixture test in the
tasks, not a guess:

- If config wins (expected): passive overrides ship as designed.
- If it does not: stop and re-plan. Do not silently switch to installer-written
  overrides, because that changes the spec's "installer MUST NOT write
  overrides" requirement and adds uninstall cleanup.

### D6: `opencode-go` is the default; `none` is the escape hatch

Installing with no flag is the common path and should produce the curated
subscription mapping. `none` leaves models unset so the host resolves them. An
unknown preset fails the install with the catalog listed and writes nothing.

### D7: Preset coverage is exhaustive

The preset must name every installed agent exactly once and nothing else. A
missing or unknown agent fails the install before any write. This turns an
incomplete preset into a loud inventory error instead of a silent host default.

### D8: No new state file

The installed files (frontmatter + marker) are the source of truth for what the
installer wrote; the host config is the source of truth for overrides. Doctor
reads both and derives `preset | override | inherit` plus `edited-managed`.
Avoids a `.hyperflow/install.json` that can disagree with the files.

## Risks / Trade-offs

- **Host override precedence is assumed** → fixture test before implementation
  is considered done; defined fallback is re-planning, not a silent active write.
- **Global vs project agent shadowing** → discovery order decides which file is
  active; document that a project install overrides a global one and verify with
  two installs in one test.
- **Digest is byte-exact** → a trailing newline or line-ending change counts as
  an edit. The failure mode is conservative (preserve + stage), never a clobber.
- **First upgrade after this change may rewrite all managed agents** → expected
  when the preset differs from the old state; backups are written and the run
  reports every path.
- **Edited agents silently drift from the preset** → doctor flags
  `edited-managed`; the user can diff against `.new` or `--force` to adopt.
- **Preset staleness** → model catalogs change; a preset is a snapshot. Doctor
  reports the model but not "this model is newer"; refreshing presets is a
  release task, not runtime behavior.

## Migration Plan

1. Bump `TEMPLATE_VERSION` to 2 (agent content and marker shape change).
2. Ship `opencode-go`, `free`, `none`; default to `opencode-go`.
3. Re-running install upgrades v1 managed agents with backups; any file without
   a HyperFlow marker still conflicts unless `--force`.
4. Rollback: `install --preset none` removes model selection; backups are kept
   for the previous files, and uninstall remains unchanged.

## Open Questions

None blocking. The two host behaviors above are verification tasks with defined
stop conditions, not deferred design choices.
