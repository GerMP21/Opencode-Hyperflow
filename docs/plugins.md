# The HyperFlow Plugin

> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the behaviour shipped in package version `1.0.0-rc`.
> The **Current shipped state** section at the end states what the package ships today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

HyperFlow is a single plugin: identity `hyperflow`, targeting OpenCode 2.x only. It registers the HyperFlow tools, commands and skills with the host at load time, injects the current workflow phase into each session, asserts permission before destructive operations, and denies deployment in every phase. Everything the plugin does is registered from one place, and everything it registers is released on unload.

OpenCode 1 is not supported. The retired V1 SDK (`@opencode-ai/plugin`) is gone from the package and from the test matrix, and a V1-shaped plugin implementation is rejected at load time rather than silently registering nothing.


---

## The host plugin model in OpenCode 2

An OpenCode 2 plugin is a module the host loads at startup that declares a stable identity and a `setup` function. The setup function receives the host context (project directory, host client, host APIs) and performs registration explicitly: tools, commands, skills, hooks and event subscriptions are each registered through the host API they belong to. Setup returns a cleanup function, which the host calls on unload.

This differs from OpenCode 1 in four ways that matter to HyperFlow:

| Concern | OpenCode 1 (retired) | OpenCode 2 (target) |
|---|---|---|
| Entry | A function returning one `hooks` object keyed by V1 hook names | A plugin definition with a stable `id` and a `setup` function |
| Registration | One hooks object plus a `tool` property | Explicit host APIs for tools, commands, skills, hooks and events |
| Load failure | An unloaded or inert plugin could leave a session with zero hooks and no error | A V1 signature or V1 hook name is rejected at load, and diagnostics report the plugin as not registered |
| Local install | Package name resolved from config | Directory path under `.opencode/plugins/` |
| Commands and skills | Installed as files in the project | Registered from content packaged with the plugin |

The V1 signature and the V1 hook names (`tool.execute.before`, `tool.execute.after`, `command.executed`, `shell.env`, `session.compacted`) no longer exist. Nothing in HyperFlow refers to them.

### Plugin identity and install shape

| Property | Value |
|---|---|
| Identity | `hyperflow` — stable across versions, installs and projects |
| Install location | `.opencode/plugins/hyperflow/` (a directory, not a file) holding `package.json` and an `index.js` that re-exports the `opencode-hyperflow` package, which must be a project dependency |
| Configuration key | `plugins` |
| Host target | OpenCode 2.x; the reference host for v1.0 verification is 2.3.0 |
| Reported by doctor | Identity, package version, host contract version |

The identity is what the doctor reports and what the loader deduplicates on. Two installs of the same version in two repositories report the same identity; they are distinguishable by project, not by plugin name.

---

## Lifecycle

### 1. Load

The host reads the project configuration, resolves the plugin directory, imports the module and reads its plugin definition. The plugin reads `.hyperflow/` state to know where the project stands, and fails with a diagnostic if the state it finds cannot be read. A plugin that declares a V1 signature or a V1 hook name fails here, by name, instead of loading into an inert session.

### 2. Register

`setup` registers, in one pass:

- every entry in the tool registry, under the HyperFlow tool namespace;
- all 21 `/hf-*` commands, each with a name, description, owning agent and packaged prompt body;
- every HyperFlow skill, resolved from packaged content;
- the session-context hook, which injects phase, blockers and next legal actions;
- the permission assertions used by destructive operations;
- the event subscription that feeds workflow telemetry.

Registration is all-or-nothing per surface. A duplicate tool name, an unresolvable skill, or two command entries claiming one name fails the load and names the offending entry, rather than registering one of them arbitrarily.

### 3. Run

While the session runs the plugin does four things: it enforces command preflight, it answers session-context requests, it asserts permission before destructive operations, and it appends telemetry events.

Command preflight runs before any model turn. Each command checks phase legality, approval state and gate state in code; only a passing preflight switches to the owning agent and sends the prompt body. A command that fails preflight returns the current phase, the blocking reasons and the next legal action, and writes nothing.

Session context is bounded. The hook injects the current phase, the active blockers, and the next legal actions — derived from `.hyperflow/` — and never raw logs or full artifacts. When the project is BLOCKED the context names the blocking reasons and states that no advancing action is legal.

Permission assertions apply to file deletion, dependency installation, migration, commit, and edits to security-critical code. Each requires a recorded grant for the operation and the resources it targets; without one the operation is refused and the refusal names the missing approval kind. Deployment is denied in every phase, regardless of approval state.

### 4. Teardown

The host unloads or replaces a plugin by calling the cleanup function returned from `setup`. Teardown releases every subscription, watcher, timer and hook the plugin created, and writes no workflow state. Unloading and reloading within one host process leaves each hook, subscription and command registered exactly once, and leaves `.hyperflow/` byte-identical.

---

## What the plugin registers

### Tools — one registry, one namespace

All 36 HyperFlow tools are entries in a single registry table: name, description, argument schema, handler. The table is the only source of the tool surface. A source file does not add a tool; adding an entry does. Every entry is registered under the HyperFlow tool namespace, the exposed name set contains no duplicates and no names outside the registry, and the count equals the number of registry entries.

Arguments are declared once and converted to the host's schema. The host never sees the internal validation library, and the argument-shape divergence between a tool's declaration and its implementation is a build-time failure rather than a runtime surprise.

### Commands — 21, preflight-first

All 21 user-facing commands are registered programmatically at load, so a project with no installed command files still gets the full command surface:

`init`, `load-prd`, `spec`, `bugfix`, `refactor`, `clarify`, `plan`, `replan`, `tasks`, `testmap`, `implement`, `next`, `loop`, `verify`, `fuzz`, `ablate`, `review`, `ship`, `status`, `handoff`, `reset`.

Each command carries a stable name, a description and an owning agent, and its prompt body comes from content packaged with the plugin. The surface stays at 21: new behaviour lands inside an existing command rather than as an additional user-facing command.

### Skills — registered from packaged content

HyperFlow skills are registered from packaged content, so a project gains the skill set without copying skill directories, and each registered skill resolves to exactly one packaged definition. A registered skill name with no packaged definition fails registration with a diagnostic naming the skill.

### Agents — installed files, not registered

Agents are the one asset the plugin cannot register. The host's agent API can list, get, update and remove agents but cannot add one, so the 16 agents remain installed files in the project. Installation is therefore agents-only; commands and skills never touch the project tree.

This asymmetry is deliberate and is the reason the installer still exists in v1.0: it installs agents, writes the state tree, and merges configuration. It does not install commands, tools or skills.

---

## Host domains used

| Host domain | What HyperFlow uses it for | What it may not be used for |
|---|---|---|
| Tool registry | Registering the 43 registry entries under one namespace | Registering tools from outside the registry |
| Command registry | Registering the 21 commands with their prompt bodies and owning agents | Installing command files into the project |
| Skill registry | Registering skills from packaged content | Copying skill directories into the project |
| Session context hook | Injecting phase, active blockers, next legal actions | Embedding raw logs or full artifacts |
| Permission assertion API | Gating deletion, dependency install, migration, commit, security-critical edits | Granting itself an approval |
| Event subscription | Feeding workflow telemetry | Sending data off the machine — telemetry is local-only |
| Agent API | Reading the installed agent set for diagnostics | Adding agents — the host cannot, so agents are files |
| Plugin storage | At most two preferences: telemetry consent and the last doctor run | Storing workflow state — `.hyperflow/` stays the state store |

### The audited surface

The package pins `@opencode/plugin` to `~2.3.2`, and a test fails when the installed minor moves. The surface the plugin calls is checked against the host declarations:

| Host call | Use |
|---|---|
| `Plugin.define({ id, setup })` | One definition, one stable identity |
| `context.location.directory` | The project root |
| `context.tool.transform` → `namespace`, `add` | The tool registry |
| `context.tool.hook("execute.before")` | The phase and deploy guard |
| `context.command.transform` → `add` | The 21 commands |
| `context.skill.transform` → `add` | The packaged skills |
| `context.session.hook("context")` | Phase, blockers, next actions |
| `context.session.create`, `prompt`, `wait`, `switchAgent` | Child sessions for the loop modes |
| `context.permission.list` | Pending approvals reported to the user |
| `context.mcp.list` | Browser automation availability, read-only |
| `registration.dispose()` | Teardown on unload |

`doctor` judges the host range the package ships against the audited minor and reports `OPENCODE_HOST_MINOR_MISMATCH` when it is outside it. A project-level `@opencode/plugin` declaration is reported as a detail and does not decide the verdict.

The release tooling never assumes a POSIX shell: when `npm_execpath` names the npm CLI it is re-entered through `process.execPath`, so a Windows runner does not depend on `.cmd` resolution and a path with spaces is never re-parsed. Under another package manager the tooling falls back to the npm binary instead of passing npm arguments to it.

`session.wait` is an experimental host API and the highest-risk call on the list; the pin is what keeps a host minor from changing it silently. Skill registration is typed against the host's `Skill.Info`, and the three branded identifiers are the only casts, each explicit.

Workflow state lives in `.hyperflow/` files, which stay committable and diffable. Host plugin storage is opaque and invisible to the headless tests, so it never holds state, artifacts, approvals or gates.

---

## Configuration the installer writes

For a project with no existing registration, `npx opencode-hyperflow install` adds one entry to the project OpenCode configuration:

```json
{
  "plugins": [".opencode/plugins/hyperflow"]
}
```

The value is a directory path, because a plugin in OpenCode 2 is loaded from a directory. Configuration merging preserves comments, formatting, unrelated keys and existing plugin entries; the installer does not re-serialize the file in a way that discards comments, and only the HyperFlow registration is added or updated.

The entry in that directory re-exports `opencode-hyperflow`, so the package must be installed in the project. The documented install is therefore two steps:

```bash
npm install --save-dev opencode-hyperflow
npx opencode-hyperflow install
```

After rendering the entry, the installer resolves `opencode-hyperflow/package.json` from the plugin directory with Node's own resolver. When it cannot, the install fails with `ok: false`, names `npm install --save-dev opencode-hyperflow`, and writes no directory, configuration or state. A dry run reports the same result without failing and without writing. `--allow-unresolved` is the deliberate exception for an offline install: the registration is written, the warning is reported, and `doctor` keeps failing until the package is added.


### Legacy `plugin` entry

Projects installed by earlier releases carry the singular `plugin` key with a package name:

```json
{
  "plugin": ["opencode-hyperflow"]
}
```

That key is legacy: it is still read, and it is read without producing a duplicate registration. The loader recognises an existing HyperFlow entry under either key and loads the plugin once. The installer recognises a legacy entry, carries it over to `plugins` in directory form, and does not leave the singular key alongside it, so no project ends up with both keys describing one plugin.

### Uninstall

`npx opencode-hyperflow uninstall` removes the registration, removes the installed plugin directory, and leaves `.hyperflow/` state and artifacts in place unless the user explicitly asks otherwise.

### Install and uninstall lifecycle

**Install plans before it writes.** Every asset decision is computed first. If a user-modified file conflicts and `--force` is absent, the install returns the conflict and writes nothing: no directory, no `opencode.json` change, no model update. If a write fails after the plan starts, the files created in that run are removed and any overwritten file is restored from its backup. A rollback that cannot complete is reported as `partial: true` with the written paths, and `doctor` reports `PARTIAL_INSTALL_DETECTED`. A setup failure after the plugin has registered some surfaces releases those registrations before the failure is reported.

**Uninstall backs up the configuration.** Before editing `opencode.json`, uninstall writes a backup beside it and then removes the plugin registrations and the agent model entries. An `agents` object left empty is removed; other keys and comments are preserved. It deletes the ownership record `.hyperflow/agent-models.json`; the workflow state and the user's artifacts remain.

**Backups follow one convention.** Installer backups are `<file>.<ISO timestamp>.bak`. `uninstall --remove-backups` deletes exactly those managed backups for the paths the install touched, and leaves unrelated `.bak` files alone. Without the flag, the backups are counted as kept.

---

## The six PRD plugin modules, mapped

The PRD describes six plugin modules (§14). In v1.0 they are six responsibilities inside one plugin, not six files. Splitting them out would recreate the failure the rewrite removes: several entry points sharing one host lifecycle, each able to drift from the rest.

| PRD module | Target responsibility | Where it lives |
|---|---|---|
| `hyperflow-core.ts` — workflow state machine | Read and validate state, enforce legal transitions, track phase, task, active plan and gate status, prevent illegal jumps | Workflow kernel in `src/core/workflow/`; handles resolved by `src/plugin/runtime.ts` |
| `hyperflow-router.ts` — route commands to agents | Command → owning agent, decided at registration and checked at preflight | `src/plugin/command-registry.ts` |
| `hyperflow-context.ts` — token efficiency | Phase-scoped context: current phase, blockers, next legal actions; exclude raw logs, deduplicate artifacts | Session-context hook in `src/plugin/hooks.ts`, with skill content supplying the packs |
| `hyperflow-permissions.ts` — phase-aware policy | Phase-scoped allowed paths, approval-required operations and denied operations | Permission assertions in `src/plugin/hooks.ts`, rules owned by the kernel |
| `hyperflow-checkpoints.ts` — human approval gate | The ten approval kinds, their grants and their durability | Approval records in the kernel, surfaced through the plugin |
| `hyperflow-telemetry.ts` — workflow performance | Phase duration, artifact and task counts, repair loops, test results, coverage, approvals | Event subscription in `src/plugin/hooks.ts`, metrics in the local telemetry store |

What changes in each:

- **Core.** The kernel becomes the only writer of `state.phase`. Commands request transitions; they never assign a phase. Six phases that were unreachable become reachable because `/hf-ship` and `/hf-handoff` exist.
- **Router.** Routing is no longer a runtime guess based on failed gates: every command has a declared owning agent, and preflight decides whether the command runs at all.
- **Context.** Context packs become a session-context injection derived from state, not an agent-side chore. The injected context stays bounded to phase, blockers and next legal actions.
- **Permissions.** The all-or-nothing bash gate becomes a phase-scoped policy with ten approval kinds and a resolved-action deploy denial.
- **Checkpoints.** Approvals become durable project state: kind, covered resources, timestamp, surviving restarts.
- **Telemetry.** Log lines become workflow events: appended locally, aggregated on request, reported as unavailable rather than estimated when unmeasurable.

---

## Verifying a healthy installation


`npx opencode-hyperflow doctor` is the single check. It is read-only: it creates, modifies and deletes nothing, including state, logs, caches and configuration. It reports:

- the plugin identity, the installed package version, and the host contract version the plugin targets;
- that the project configuration registers the plugin — read from the actual configuration file, under `plugins` or the legacy `plugin` key — and whether that is a single registration;
- that the plugin directory exists and is a directory;
- that the plugin directory resolves `opencode-hyperflow` — reported as `PLUGIN_PACKAGE_UNRESOLVED` and a failing check when the entry would load into nothing;
- measured asset counts, taken from the files actually present: agents installed, and zero when zero are present. No floor, no expected minimum;
- `.hyperflow/` presence and directory set, `state.json` validity, `test-map` validity;
- the configured test and lint commands, actually executed, with their output;
- the PRD checks that are not implemented, marked as not implemented rather than as passing.

Inside a session, `/hf-status` reports the current phase, active blockers and next legal actions — the same facts the session context injects. If the two disagree, the plugin is not registered.

A healthy install answers three questions without ambiguity: the plugin is registered once, it registered its surfaces on load, and the phase it reports matches the state on disk.

---

Derived state is ignored rather than committed: `.hyperflow/telemetry/`, `.hyperflow/verification/`, `.hyperflow/backups/`, and `.hyperflow/audit.log` are regenerated by the commands that produce them. The committed `.hyperflow/` tree holds authored artifacts only.

## Releasing

1. Bump `version` in `package.json` and add a matching `## [x.y.z] — date` heading to `CHANGELOG.md`; the package-metadata test checks that heading.
2. Run `npm run verify`. It must exit 0, including the production audit and the packed-install release check.
3. Commit the bump, tag it `vX.Y.Z`, and push the tag.
4. The tag workflow runs the same gate on the tagged commit, checks the tag against the manifest, and publishes with provenance. A mismatch stops before the publish step.

A prerelease publishes under the `next` dist-tag; a stable version publishes under `latest`.
5. Publishing stays human-initiated: nothing in `/hf-ship` publishes, tags, or deploys.

CI publishes with lifecycle scripts disabled, because the verify job has already run the full gate on the same commit and the publish step is the only one holding the registry token. A local `npm publish` still runs the gate through `prepublishOnly`.

CI and the tag workflow set `HYPERFLOW_REQUIRE_AUDIT=1`, which turns an unreachable registry into a failure instead of a skip. Locally, `npm run verify` reports the audit as skipped when `npm_config_offline` is set.

## Troubleshooting

### Host version too old

**Symptom.** The plugin does not load, or the session exposes no HyperFlow tools or commands.

**Cause.** The host is OpenCode 1.x, or a 2.x release older than the supported minimum. V1 plugin implementations do not load in OpenCode 2, and this plugin targets OpenCode 2 only.

**Resolution.** Upgrade the host to the supported 2.x line. There is no compatibility mode and no dual publication: OpenCode 1 is unsupported, and the plugin says so by name and version rather than loading partially.

### Plugin path is not a directory

**Symptom.** Load fails with a path diagnostic; `doctor` reports the plugin path as invalid; the registered path points at a `.ts` file.

**Cause.** The registration still uses the V1 form — a package name or a single module file. OpenCode 2 loads a plugin from a directory.

**Resolution.** Re-run `npx opencode-hyperflow install` so the configuration entry becomes the directory path `.opencode/plugins/hyperflow`, and confirm the directory contains `package.json` and `index.js`, and that `opencode-hyperflow` is installed in the project (`npm install --save-dev opencode-hyperflow`) so the entry can resolve it. If the entry was added by hand, replace the file path with the directory path.

### Duplicate registration

**Symptom.** `doctor` reports more than one registration, or a hook or command fires twice in one session.

**Cause.** The project carries both a legacy `plugin` entry and a `plugins` entry for HyperFlow, or the entry was added manually in addition to the installed one.

**Resolution.** Run `npx opencode-hyperflow install`. It recognises the existing registration under either key, keeps exactly one `plugins` entry, and reports that the registration was already present. Duplicate hook execution after a reload within one session is a teardown bug, not a configuration problem: the plugin must release every subscription on unload, and a reload must register each hook exactly once.

---

## Current shipped state

| Area | Shipped today |
|---|---|
| Host contract | One `Plugin.define` entry for OpenCode 2 (identity `hyperflow`); V1 signatures and hook names are not used. |
| Plugin modules | Tools, commands, skills, session context, tool guard, and runtime inside the plugin; teardown releases every registration. |
| Tool surface | One registry of 43 entries, one namespace, contract-tested. |
| Commands | 21 registered programmatically; preflight before any model turn; packaged prompt bodies; agent switch after preflight. |
| Skills | 37 registered from packaged content; nothing copied. |
| Configuration | One `plugins` directory entry (`.opencode/plugins/hyperflow`); a legacy `plugin` entry is read and not duplicated. |
| `.opencode/package.json` | Not part of the install; registration is a directory path. |
| Doctor | Reports identity, version, measured counts, registration, plugin entry and package resolution, agent posture, and configured test/lint runs; read-only. |
| Teardown | Every registration released; no state written during teardown. |

## See also

- [Architecture](architecture.md) — how the plugin layer, kernel, tools and artifacts fit together
- [Tools Reference](tools.md) — the registry entries and their argument and result contracts
- [Commands Reference](commands.md) — what each `/hf-*` command does and what preflight it enforces
- [Safety and Permission Model](safety.md) — the posture, the ten approval kinds and the phase-scoped rules the plugin enforces
- [Troubleshooting](troubleshooting.md) — install, configuration and runtime failures beyond the plugin
