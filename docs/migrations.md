> **Status: TARGET — HyperFlow v1.0 on OpenCode 2.**
> This page describes the behaviour HyperFlow will have once the change `v1-parity-opencode-2` is implemented.
> It is written ahead of the code. The **Current shipped state** section at the end of this page states what the released package does today and where the gap is.
> Plan of record: `openspec/changes/v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

# Migration and Upgrade Guide

This guide covers the move from HyperFlow's v1 project layout to v2: what the migration does to
`.hyperflow/state.json`, to the artifact tree, to the installed plugin, and to the task graph. It also
states the rollback story and which package version reads which schema version.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## What a migration guarantees

Every project artifact that carries a `version` marker is read through one migration registry. The
guarantees are the same for all of them:

- **Migrate before validate.** The registry reads the raw file, inspects its version marker, and applies
  the ordered migrations for that version. Validation against the current schema runs on the migrated
  value, never on the raw one. A v1 file is therefore not rejected merely for being v1.
- **One step at a time.** Each migration has one source version, one target version, and one named
  transformation. A file that is two versions behind passes through every intermediate step in order.
  There is no "jump" migration that skips a version.
- **Audited.** A successful migration is recorded in `.hyperflow/audit.log` as a `MigrationRecord`
  (`id`, `fromVersion`, `toVersion`, `name`, `appliedAt`, `status: "applied"`, `diagnostics`). The record
  is what a later reader uses to answer "when did this project change shape, and under which package".
- **Atomic and backed up.** The upgraded file is written atomically. If a file already existed, its
  previous bytes are retained under the repository's backup convention:
  `<file>.<ISO-8601 timestamp>.bak` next to the original.
- **Idempotent.** Re-reading an already-migrated file performs no work, writes no file, and appends no
  audit event. Running the same package twice against the same project is a no-op.
- **Forward-only schema, recoverable data.** The schema never moves backwards on its own. Reverting the
  *package* is a separate, explicit act; see [Rollback](#rollback).

### The upgrade pipeline

```
1. Read the file as bytes; do not parse it against the current schema yet.
2. Read the version marker. Missing or non-numeric → unrecoverable (below).
3. Look up the version in the migration registry. Unknown → unrecoverable (below).
4. Apply the registered migration(s) in order, collecting diagnostics.
5. Validate the migrated value against the current schema.
6. Copy the pre-migration file aside as <file>.<timestamp>.bak.
7. Write the migrated value atomically; update the version marker.
8. Append the MigrationRecord to .hyperflow/audit.log.
```

Steps 1–5 run inside a normal workflow read: the first `/hf-status` or `opencode-hyperflow status` after
an upgrade is what upgrades the project. Nothing has to be invoked separately to migrate. The doctor is
read-only and does not perform the migration; it reports that a migration is pending and leaves every
file untouched.

### When a state cannot be interpreted

A state file that is not JSON, that is missing a numeric `version`, or whose version has no registered
migration is **not** discarded and **not** silently replaced. The registry:

1. copies the original bytes aside as `state.json.<timestamp>.bak` (the original is never overwritten);
2. writes a fresh state in phase **BLOCKED** with a diagnostic that names the file and the reason
   (`INVALID_STATE_VERSION`, `UNSUPPORTED_STATE_VERSION`, or `INVALID_STATE` for a value that parsed but
   failed validation);
3. records the recovery as a `MigrationRecord` with `status: "recovered"` in the audit log.

BLOCKED is a dead end for advancement, which is the point: no command can move a project from BLOCKED
to SHIP_READY, and the next session's injected context names the blocking reason. Recovery is a manual
act — repair the file from the backup, or restore `.hyperflow/` from version control, then reopen the
project.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## State schema v1 → v2

Schema v2 keeps everything a v1 project already recorded and adds the workspace manifest. It does not
rewrite existing values, renumber identifiers, or re-derive history.

### `state.json`

| Old field (v1) | New field (v2) | Transformation | What happens to existing values |
|---|---|---|---|
| `version: 1` | `version: 2` | Version marker bumped by the migration | Replaced; the pre-migration file is retained as a `.bak` |
| `project.root` | `project.root` | Unchanged | Retained. Single-repository projects keep using it as the project anchor (decision D4) |
| — | `workspace.repos[]` | Created: one entry per registered repository, each with `id`, `root`, `role`, `languages`, `frameworks` | One entry is created from the former single repository; its `root` is `project.root`, its `role` is `primary`, its languages and frameworks are copied from `project` |
| `project.name` | `project.name` | Unchanged | Preserved verbatim; never re-derived from the directory name |
| `project.languages`, `project.frameworks` | same fields, mirrored into the primary `workspace.repos[]` entry | Copied | Preserved; the manifest copy is an addition, not a replacement |
| `project.stackStatus` | `project.stackStatus` | Unchanged | Preserved; a migration never resets a selected stack to `unknown` |
| `phase` | `phase` | Unchanged value, validated after migration | Preserved. The value must be one of the 21 phases; only the kernel may change it afterwards |
| `approvals` | `approvals` | Unchanged; `records` defaults to `[]` when the key is absent | Every existing grant survives, so an approved plan is not re-asked after an upgrade |
| `gates` | `gates` | Unchanged | Preserved as recorded; per-gate limits live in `quality-gates.json`, not here |
| `activePlanId`, `currentTaskId` | same fields | Unchanged | Preserved as recorded. A reference is never cleared by the migration |
| `artifactCounters` | `artifactCounters` | Unchanged | Preserved; counters are not recomputed from the directory listing |
| `metrics` | `metrics` | Unchanged | Preserved; historical counts are not back-filled and are not zeroed |

### Companion records

The versioned companion files (`tasks.json`, `test-map.json`, `quality-gates.json`) carry their own
`version` marker and are upgraded on first read by the same registry, in the same read that upgrades
`state.json`. The plan and decision frontmatter is migrated in place, one file at a time.

| File | Old shape | New shape | What happens to existing values |
|---|---|---|---|
| `quality-gates.json` | array of `{ id, name, status, required, … }` (decision D9) | Same array; entries gain optional `threshold` and `maximum` | Existing entries load unchanged; missing limits are read from the documented defaults — `coverageMinimum.threshold: 80`, `specDrift.maximum: 0`, `behaviorDriftForRefactor.maximum: 0` |
| `tasks.json` — `version` | `1` | `2` | Bumped |
| `tasks.json` — task dependencies | `depends_on: []` | `dependencies` | Renamed field; recorded edges are carried across. An empty list stays empty — see [Task-graph migration](#task-graph-migration) |
| `tasks.json` — task repository | — | `repo` | Every existing task is bound to the primary repository's `id`; no task is left unbound |
| `tasks.json` — `parallelizable` | Hardcoded `true` | Derived flag | Recomputed from dependency completeness and expected-file overlap where both are known; advisory only, because scheduling re-derives it |
| `test-map.json` | no browser slot | Optional browser end-to-end slot (`framework`, `command`, `missingDependencies`) | Set to `null`; the browser gate then reports setup-required rather than failing |
| Plan frontmatter | no `supersedes` | `supersedes` | Previous plan version's identifier where the chain can be reconstructed, otherwise `null`. Earlier plan files are not modified |
| Decision frontmatter | `supersedes: []` | `supersedes` populated on conflict | Historical decisions keep `[]`; new decisions that contradict an accepted one name it |

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## Artifact tree migration

The migration adds the missing artifact homes and the canonical verification file names. It is additive:
no existing artifact is moved, renamed, or deleted, because every one of them is evidence a later
session may cite.

| Path | Before | After | Behaviour |
|---|---|---|---|
| `.hyperflow/architecture/` | absent | created | Created empty; `/hf-plan` writes architecture records here |
| `.hyperflow/contracts/` | absent | created | Created empty; `/hf-plan` writes interface contracts here |
| `.hyperflow/ci/` | absent | created | Created empty; `/hf-ship` writes generated CI configuration here |
| `.hyperflow/telemetry/` | absent | created | Holds the append-only event store and `summary.json` |
| `.hyperflow/scheduler/` | absent | created | Holds per-run scheduler results, including each task's final state and any merge conflict |
| `.hyperflow/ablation/` | absent | created | Holds ablation run evidence and the mode used (AST or fallback) |
| `.hyperflow/release.md` | absent | created on the first `/hf-ship` | Release notes and release instructions; never a deployment |
| `.hyperflow/rollback.md` | absent | created on the first `/hf-ship` | The rollback plan the release is shipped with |
| `.hyperflow/verification/coverage.json` | coverage captured under an ad-hoc name | canonical name | New runs write here; older logs are left in place and remain readable |
| `.hyperflow/verification/security-review.md` | review output written under a different name | canonical name | The security review gate cites this path as its evidence |
| `.hyperflow/verification/fuzz.log` | fuzz output written under an ad-hoc log name | canonical name | The fuzz smoke gate cites this path as its evidence |
| `.hyperflow/prd/`, `specs/`, `questions/`, `decisions/`, `plans/`, `verification/` | present | unchanged | Untouched by the migration |
| `.hyperflow/audit.log`, `tasks.json`, `test-map.json`, `quality-gates.json`, `quality-report.json`, `handoff.md` | present | unchanged paths | Upgraded in place where they carry a version marker |

The installer's directory list and the shared bootstrap read the same table, so a fresh install and an
upgraded project converge on the same tree.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## Plugin and host migration

The package moves from the OpenCode 1 plugin SDK to OpenCode 2 (decision D1) and from a file entry to a
directory entry (decision D12). This is the part of the upgrade a user performs by hand; the state
migration then happens on the first read.

| Aspect | v1 / OpenCode 1 | v2 / OpenCode 2 |
|---|---|---|
| SDK dependency | `@opencode-ai/plugin` 1.x | `@opencode/plugin` 2.x only; the V1 SDK is not a dependency |
| Plugin identity | none exported — the package exposes no plugin factory | Stable identity `hyperflow`, reported by doctor with the package version and the host contract version |
| Installed form | a single file (`.opencode/plugins/hyperflow.js`) | a directory (`.opencode/plugins/hyperflow/`) whose entry the host loads |
| Config key | `plugin` | `plugins` |
| Legacy entry | the only form | still read, and carried over to `plugins` without leaving both keys behind |
| Commands / tools / skills | copied into `.opencode/commands`, `.opencode/tools`, `.opencode/skills` | packaged and registered by the plugin at load; nothing copied |
| Installed files | agents + commands + skills + tools + plugins | agents only |
| Registration count | can end up duplicated | exactly one registration; a second install reports "already present" |

Migration steps, in order:

1. **Reinstall the plugin as a directory.** Run `opencode-hyperflow install` with the v1.0 package. It
   writes `.opencode/plugins/hyperflow/` and records one `plugins` entry whose value is that directory.
2. **Handle the legacy key.** If the configuration carried `plugin: ["opencode-hyperflow"]`, the entry is
   recognised as the same plugin, carried over to `plugins`, and the singular key is not left beside it.
   The merge preserves unrelated keys, formatting, and comments; it does not re-serialize the file.
3. **Delete the stale copied assets.** Commands, tools, and skills that the old installer copied into
   `.opencode/` are no longer the source of truth. They can be removed; leaving them is inert but
   confusing, because the plugin registers the real ones. Agent files stay installed.
4. **Restart the host.** The host loads the directory entry on startup and registers the tool registry,
   the 21 commands, the skills, and the session hooks in one load.
5. **Let the state upgrade.** The first read of `.hyperflow/state.json` through a workflow command or
   `opencode-hyperflow status` applies the v1 → v2 migration and writes the audit record. The doctor
   reports the pending migration but, being read-only, does not apply it.
6. **Confirm with the doctor.** It must report the plugin identity, the measured agent count, and a
   passing plugin-registration check before you continue work.

A project on OpenCode 1 cannot run this layout. There is no dual-support path: V1 plugins do not load in
OpenCode 2, and the v1.0 package does not target OpenCode 1. The doctor says so plainly instead of
reporting a partial install.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## Task-graph migration

A v1 task graph cannot answer "what may run at the same time", because it never recorded it:
`depends_on` was always empty and `parallelizable` was hardcoded `true`. The migration makes the
absence visible instead of turning it into a false answer.

| Element | v1 | v2 after migration |
|---|---|---|
| Dependency field | `depends_on`, always `[]` | `dependencies`, carrying whatever edges the file actually recorded |
| Missing dependency data | indistinguishable from "no dependencies" | Distinguishable: `[]` on every task is treated as **unknown**, not as independence |
| `parallelizable` | `true` for every task, written into the file | Derived at scheduling time from dependency completeness and expected-file overlap; the stored flag is advisory and cannot override a dependency |
| Edges | — | Written by `/hf-tasks` from the plan's recorded structures; the migration does not invent them |
| Scheduling an all-empty graph | Ran everything concurrently | Serializes the tasks or reports the missing dependency data as a blocker |

The migration deliberately does not synthesise edges from task order or file names: a guessed edge is
indistinguishable from a real one afterwards. To get a dependency-aware graph, run `/hf-tasks` again
from the active plan — it writes real edges, done conditions, test types, and the repository binding for
every task. Until then, the scheduler refuses to treat the graph as parallel-ready.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## Plan and decision supersede chains

Projects that already carry several plan versions keep all of them. The migration reconstructs the
lineage as far as the files support it and stops rather than guessing.

- **Plans.** Each version gains `supersedes` pointing at the version immediately before it in
  identifier order. Earlier files are never rewritten, so `PLAN-0001` stays byte-identical. The active
  plan is unchanged: exactly one version remains active, and its chain is traversable back to the first
  version. Where the order cannot be established, `supersedes` is left `null` and the chain is reported
  as incomplete rather than fabricated.
- **Decisions.** Existing decision records keep `supersedes: []`. A historical conflict is not
  auto-linked, because the package cannot know which of two recorded decisions the project actually
  intended. Conflicts are reported for review; the next decision written through `/hf-clarify` or
  `/hf-replan` names the one it replaces, and the replaced decision is marked `superseded`.
- **New chains.** From v2 onward, every re-plan writes a comparison artifact naming its predecessor and
  successor, and every conflicting decision is linked through the supersede list in the same write.

A project with history therefore has: unwritten history where the files never recorded it, an explicit
marker where the chain is incomplete, and a complete chain for everything produced under v2.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## Rollback

The schema upgrade is forward-only: no down-migration ships with the package. Rollback means restoring
project files, not un-migrating them.

| You want to | Do this | Result |
|---|---|---|
| Undo one migration step | `git revert` the commit that introduced it | Code and assets return to the prior step; because each step ships as its own commit, the project stays readable at every point in the sequence |
| Undo the whole upgrade | Restore `.hyperflow/` from the commit before the first v1.0 run, then reinstall the previous package version | The old schema and the old package agree again |
| Recover a single damaged file | Copy `<file>.<timestamp>.bak` over `<file>` | The pre-migration bytes return; the next read migrates them again if the current package is v1.0 |
| Keep the new schema but fix data | Edit the file, then reopen the project | The edit is validated on the next read; invalid content sends the project to BLOCKED with a diagnostic |
| Return to OpenCode 1 | Not supported | The host port is the one-way door (see below) |

**The one-way door is the host port.** Reverting the plugin to the V1 SDK produces a package that no
longer loads on OpenCode 2. Every other step in the migration is independently revertible; this one is
accepted deliberately, because the supported host is 2.x.

Restoring an older `.hyperflow/` tree while running v1.0 is safe: the state is migrated again on the
first read, the work is audited again, and no artifact is lost. Restoring an older package while the
tree is at v2 is not safe — an older package refuses the newer version and reports it, rather than
misreading it.

## Compatibility matrix

| Package version | Supported host | State schema written | State schema read |
|---|---|---|---|
| `0.1.0` (released) | OpenCode 1.x via `@opencode-ai/plugin` 1.x | 1 | 1 |
| `1.0.x` (target) | OpenCode 2.x only | 2 | 1 (migrated on first read), 2 |
| Future 1.x | OpenCode 2.x only | 2 until a new migration ships | Every version with a registered migration; unknown versions become BLOCKED |

The package reports its own version, its stable plugin identity, and the host contract version it
targets through the doctor. A host major outside the supported column is reported as unsupported; it is
never reported as a partial install.

## Upgrading an existing project

```bash
# 1. Commit the current workflow state so the upgrade has an undo point.
git add .hyperflow && git commit -m "before HyperFlow v1.0 upgrade"

# 2. Install the v1.0 package as a directory plugin.
opencode-hyperflow install

# 3. Check the installation before doing workflow work.
opencode-hyperflow doctor

# 4. Read the state once, which performs the v1 -> v2 migration.
opencode-hyperflow status

# 5. Confirm the phase, the active plan, and the blockers are what you expect.
#    (Inside OpenCode, /hf-status reports the same facts with the next legal action.)
```

If step 4 reports BLOCKED, the state was not interpretable. Follow
[state recovery](troubleshooting.md#state-and-recovery) before touching any other artifact.

## Current shipped state

The released package is `0.1.0`. It runs on the OpenCode 1 SDK, writes schema v1, and has no v1 → v2
migration.

| Area | Released today | Target (v1.0) |
|---|---|---|
| State schema | `version: 1`; no `workspace`, no gate `threshold`/`maximum`, no browser test-map slot | `version: 2` with a workspace manifest, gate limits, and a browser slot; v1 files migrated on read |
| Migration registry | One entry: a "v1 identity migration". It also scrubs the legacy `project` keys `testRunners`, `linters`, `typecheck`, and recovers unreadable state into BLOCKED | Ordered v1 → v2 field migration, applied before validation, recorded in the audit log |
| Corrupt state | Recovered into a fresh BLOCKED state with a diagnostic; there is no migration beyond v1 to apply | BLOCKED with the diagnostic, and the original file preserved before any rewrite |
| Artifact directories | `.hyperflow/` plus `prd`, `specs`, `questions`, `decisions`, `plans`, `verification` | Adds `architecture`, `contracts`, `ci`, `telemetry`, `scheduler`, `ablation`, plus `release.md` and `rollback.md` |
| Verification files | Per-run names written ad hoc | `coverage.json`, `security-review.md`, `fuzz.log` at the canonical paths |
| Task graph | `depends_on` is always empty; `parallelizable` is hardcoded `true` | `dependencies` populated from the plan; `parallelizable` derived from dependencies and file overlap |
| Decision records | `supersedes` is always empty | Populated on conflict, with the replaced decision marked superseded |
| Plugin layout | V1 file entry under the singular `plugin` key; commands, tools, and skills copied into `.opencode/` | OpenCode 2 directory entry under `plugins`; commands and skills packaged, agents installed |
| CLI surface | `install`, `uninstall`, `doctor` | `install`, `uninstall`, `doctor`, `init`, `status`, `export` |
| Host support | OpenCode 1.x | OpenCode 2.x only |

## See also

- [Troubleshooting](troubleshooting.md) — symptom → cause → fix for the v1.0 system, including state recovery
- [Schemas and Data Contracts](schemas.md) — the artifact record shapes this page migrates between
- [Architecture](architecture.md) — where the migration registry sits in the system
- [The HyperFlow Plugin](plugins.md) — plugin registration, the `plugins` key, and what a load registers
