> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the behaviour shipped in package version `1.0.0-rc`.
> The **Current shipped state** section at the end states what the package ships today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

# Troubleshooting

Every entry on this page has the same three parts: the **symptom** you observe, the **cause** in the
target system, and the **fix** that clears it. Entries are grouped by the layer that failed, because
that is the order in which to check: host load, then tools, then commands, then gates, then tasks, then
state.

## How to read this page

- **Commands starting with `opencode-hyperflow`** run in a shell, in the project root.
- **Commands starting with `/hf-`** are slash commands registered by the plugin and used inside OpenCode.
- **A refusal is not a crash.** In v1.0 a command that cannot legally proceed returns the current phase,
  the blocking reasons, and the next legal action, and writes nothing. The tables below treat a refusal
  as a diagnosis, not as a bug.

Start with three checks, in this order:

```bash
opencode-hyperflow doctor          # installation, host, plugin registration, measured counts
opencode-hyperflow status          # phase, active plan, current task, blockers, next action
/hf-status                         # same facts from inside OpenCode, plus question and task lists
```

If `doctor` reports the host as unsupported or the plugin as not registered, skip to
[the plugin does not load](#the-plugin-does-not-load). Nothing further down the page can work until the
plugin loads.

## If you are on OpenCode 1

**The plugin does not load on OpenCode 1, and v1.0 does not support it.**

The v1.0 package targets OpenCode 2.x only (decision D1). It is installed as a directory entry under the
`plugins` configuration key (decision D12), and it is built against the OpenCode 2 plugin contract. A V1
plugin implementation is rejected at load time, and the host exposes no HyperFlow tools, commands, or
skills.

What you will see:

- `opencode-hyperflow doctor` reports the host major as unsupported, not as a partial install.
- The host session lists no `/hf-*` commands and no `hyperflow`-namespaced tools.
- A `plugin` entry in the configuration may exist and still produce nothing.

There is no dual-support path. Upgrade the host to OpenCode 2.x and reinstall the plugin as a directory. The current package (`1.0.0-rc`) targets OpenCode 2.x as well; there is no OpenCode 1 line to stay on.


## The plugin does not load

| Symptom | Cause | Fix |
|---|---|---|
| Doctor reports the host major as unsupported; no `/hf-*` commands exist | The host is OpenCode 1.x. V1 plugin implementations do not load in OpenCode 2 and the v1.0 package does not target OpenCode 1 | Upgrade the host to 2.x, then reinstall. Do not look for a compatibility flag; none exists |
| Doctor says the plugin is not registered, and the config path ends in `.js` | The `plugins` entry points at a plugin **file**. OpenCode 2 requires a directory path for a local plugin | Reinstall so `.opencode/plugins/hyperflow/` exists, and point the entry at that directory, not at a file inside it |
| The plugin loads twice: hooks fire twice, commands appear duplicated, or diagnostics name a duplicate registration | Both the legacy singular `plugin` key and the current `plugins` key register HyperFlow | Keep exactly one entry, under `plugins`, with the directory value. Remove the singular `plugin` entry. Reinstall is the safe way to get this right |
| Load fails with a diagnostic naming a duplicated tool entry | The tool registry contains two entries with the same name | This is a package defect, not a project problem. Reinstall the matching package version and report the diagnostic; the host refuses to register either entry rather than choosing one |

The configuration shape the host needs:

```jsonc
{
  // comments and unrelated settings must survive installation
  "plugins": [".opencode/plugins/hyperflow"]
}
```

An install that merges into this file must preserve the comment and every unrelated key. If it does
not, you are running the pre-1.0 installer — see [Current shipped state](#current-shipped-state).

### The plugin directory cannot resolve `opencode-hyperflow`

| Symptom | Cause | Fix |
|---|---|---|
| `install` exits non-zero and says the plugin directory cannot resolve `opencode-hyperflow` | The package is not a dependency of the project. The host resolves the package from `.opencode/plugins/hyperflow`, whose entry re-exports it, so the registration would load into nothing | `npm install --save-dev opencode-hyperflow`, then run the installer again. The installer writes nothing until the package resolves |
| `doctor` fails with `PLUGIN_PACKAGE_UNRESOLVED` | The package is absent, or a stale `node_modules` was removed after the install | Same fix. The check resolves `opencode-hyperflow/package.json` from the plugin directory with Node's resolver, so a hoisted workspace dependency passes |
| `doctor` still fails after `npm install` | The dependency was added to a sibling package in a workspace, not to the project the plugin is installed in | Install it in the project that owns `.opencode/plugins/hyperflow`, or confirm the resolver walks to the hoisted copy |

Reinstalling with `--allow-unresolved` writes the registration while keeping `doctor` failing; that is
for an offline install, never a way to make the check pass.


## Tools and namespaces

| Symptom | Cause | Fix |
|---|---|---|
| The session has commands but no `hf_*` tools | Not possible after a successful load: one load registers tools, commands, skills, and hooks together. If the session shows commands without tools, the plugin did not finish loading | Treat it as a load failure: restart the host, then check the doctor's plugin-registration check and identity before anything else |
| No tools at all, and the doctor check for plugin registration fails | The registry was never loaded because the plugin did not load | Clear the load failure first — [the plugin does not load](#the-plugin-does-not-load) |
| A tool call fails as unknown even though the plugin loaded | The tool was called by a bare name. Every tool is exposed under the single HyperFlow namespace | Use the namespaced name the host lists. If the host lists no namespaced tools, the registry is empty — treat it as a load failure |
| The host lists a tool that is not in the registry, or a name appears twice | Package defect; the registry contract check should have failed the build | Reinstall the released version and report the listing |

The form to check:

```bash
opencode-hyperflow doctor --json   # plugin registration, identity, package version, measured counts
```


## Commands

| Symptom | Cause | Fix |
|---|---|---|
| No `/hf-*` commands appear at all | The plugin did not load, or the host is OpenCode 1.x. Commands are registered at plugin load, not installed as files | Check [the plugin does not load](#the-plugin-does-not-load), then restart the host |
| `/hf-implement` refuses and names a missing task graph, missing task, or unmet phase precondition | A precondition is unmet. Preflight runs in code before any model turn, so nothing was written | Read the blocker list. The codes are literal: `PHASE_PRECONDITION_FAILED`, `TASK_REQUIRED`, `STACK_SELECTION_REQUIRED`. Produce the missing artifact — for a task graph, run `/hf-tasks`; then retry |
| A command returns `Illegal phase transition: A -> B` | The requested transition is not in the legal transition table. For example, `PLAN_DRAFTED -> SHIP_READY` and `BLOCKED -> SHIP_READY` are refused by design | Run `/hf-status` and take the next legal action it names. Do not edit `phase` by hand; only the workflow kernel may write it |
| A command refuses with `SPECS_APPROVAL_REQUIRED`, `PLAN_APPROVAL_REQUIRED`, or `APPROVAL_REQUIRED` | The approval the transition depends on has not been recorded. `APPROVAL_REQUIRED` on a dependency install means that task's dependency approval is missing | Grant the approval the blocker names. Grants are written to the project state and survive restarts, so this is a one-time act per artifact or task |
| `/hf-ship` refuses and names failing gates | A required quality gate is not passing, so the project did not reach VERIFIED | Open `.hyperflow/quality-report.json`, fix the named failure, re-run `/hf-verify`. Setup-required gates are a separate case — see [quality gates](#quality-gates) |
| `/hf-implement` refuses because the targeted test already passes | The red-first rule: implementation may only begin after a failing targeted test is observed | Either the behaviour is already implemented (complete the task through the task lifecycle with the passing test as evidence), or the test is wrong (fix the test so it fails for the right reason). Re-scope in `/hf-tasks` if the task is redundant |
| `/hf-loop` stops without finishing the ready tasks | The loop halts at a boundary by design: an approval checkpoint, a blocker, a destructive action, a dependency install, a re-plan, or the repair limit | Read which boundary stopped it. Clear that boundary, then resume. This is not a partial run to retry blindly |

Every refusal leaves the phase, the artifacts, and the task graph unchanged. Retrying the same
invocation before clearing the blocker produces the same blocker set.


## Quality gates

Sixteen named gates are evaluated, and the report records every one of them. The browser end-to-end gate
is optional and appears alongside them: with no suite configured it reports setup-required, and with a
suite configured it can pass or fail. A gate that cannot run is reported as **setup-required** — distinct
from pass and from fail.

| Symptom | Cause | Fix |
|---|---|---|
| A gate reports `setup-required` instead of `failed` | The tooling or configuration the gate needs is absent. The gate did not judge your change, so it has no verdict to give | Read the named missing prerequisite. Install or configure it, then re-run `/hf-verify`. If the gate is required, shipping stays blocked until it can run |
| The browser end-to-end gate reports `setup-required` | No browser suite is configured. This is expected, not a failure: the browser capability is optional everywhere | Nothing, unless you want browser evidence. Configure a suite in the test map (`/hf-testmap`) and record the command; a configured suite that fails is a real failure and is never downgraded to setup-required |
| `coverageMinimum` fails | Measured coverage was parsed and compared with the gate's threshold (default 80). The percentage and the threshold are both recorded | Raise coverage, or change the threshold in `.hyperflow/quality-gates.json` if 80 is wrong for this project. The gate is non-required by default; do not confuse "non-required" with "measured" — it still reports its number |
| `coverageMinimum` does not pass and no percentage is recorded | The coverage command completed but its output contained no parseable percentage | The raw output is preserved as evidence. Fix the coverage command or its reporter so it prints a percentage; do not assume the command's exit code is the gate's verdict |
| `specDrift` or `behaviorDriftForRefactor` fails with a zero maximum | At least one drifting item was found and the configured maximum is 0 | The report names the drifting items. Reconcile the spec with the implementation, or restore the behaviour. Raising the maximum is a deliberate project decision, not a fix |
| A gate reports `setup-required` and the project still will not ship | A required gate cannot run | A required gate that is setup-required is not passing, so verification does not reach VERIFIED. Provide the prerequisite or make the gate non-required on purpose |

```bash
# Per-gate records, failures, warnings, recommendations, and evidence references:
cat .hyperflow/quality-report.json
```


## Tasks and parallel runs

| Symptom | Cause | Fix |
|---|---|---|
| A task refuses to start because its targeted test already passes | The red-first rule. The lifecycle refuses to implement behaviour that is already covered, because no failure was observed | Complete the task if the behaviour genuinely exists, or correct the test so it fails for the intended reason, or re-scope the task |
| A parallel run ends with a task `blocked` and names conflicting paths | Deterministic merge-back hit a conflict. The affected task is marked blocked, its result is preserved, and the conflicting paths and blocking task are recorded | Resolve the conflict in the working tree, then resume. Tasks recorded complete are not re-executed; the conflicting task is retried in a fresh copy |
| A run serialises everything, or refuses to run tasks in parallel | Every task carries an empty dependency set and the graph has no `dependenciesDeclared` marker, which is treated as **unknown**, not as independence | Regenerate the task graph with `/hf-tasks`; a graph generated from a plan that declared dependencies carries the marker, and a declared-independent graph runs concurrently. The scheduler derives parallelism from dependencies and file overlap, never from the stored `parallelizable` flag alone |
| `/hf-tasks` refuses, naming specs with no dependency entry | The active plan has no `task_dependencies` entry for those specs, and the graph would be written flat | Re-plan with `/hf-replan`, passing one entry per spec and `[]` for a genuinely independent one. Nothing is inferred from spec order; a re-plan inherits the retained specs' entries |
| A task names a repository that is not registered | The workspace manifest is the single source of truth for repository membership | Register the repository, or correct the task's `repo`. The scheduler will not dispatch work into an unregistered repository |
| A run stopped part-way and you want to continue | The run is resumable | Resume it: completed tasks are skipped, and a task that started without recording an outcome is re-run in a fresh isolated copy |

```bash
# The per-run results artifact records every selected task, its final state, and any conflict:
ls .hyperflow/scheduler/
```


## State and recovery

A corrupt or uninterpretable state file is never silently replaced. The project goes to **BLOCKED** with
a diagnostic, and the original bytes are preserved.

| Symptom | Cause | Fix |
|---|---|---|
| `opencode-hyperflow status` reports BLOCKED and a diagnostic names `.hyperflow/state.json` | The state could not be read: invalid JSON, a missing or non-numeric `version`, a version with no registered migration, or a value that failed validation after migration | Do not hand-edit the phase. Find `state.json.<timestamp>.bak`, and either restore it or repair the current file. Then reopen the project; the read re-validates it |
| The doctor says the state is invalid but the file looks fine | The JSON parses but a field violates the schema — often a value that was correct in an older schema | Read the diagnostic in `doctor --json`. Restore the `.bak` produced by the last write, or fix the named field. A valid older version marker is migrated automatically |
| A stale lock blocks every command: `State is locked by another process` | A previous process exited without releasing `.hyperflow/.state.lock` | Check whether the PID in the lock is still running. If it is gone, remove the lock file and retry. Do not remove it while a run is active |
| You upgraded and now every command refuses | The state migrated, but the recorded phase or approvals no longer permit the action you want | Run `/hf-status`: it reports the phase, blockers, and next legal action from recorded state. Migrated projects keep their approvals and phase, so the blocker is usually a genuine precondition |
| Doctor's counts disagree with what is on disk | In v1.0 this must not happen: counts are measured from the files present, a count of zero is reported as zero, and no minimum is substituted | Confirm the package version the doctor reports is `1.0.x`, then compare the report with the agent files actually present (command below). If a 1.0.x package still differs, that is a defect — report it with `doctor --json` |

```bash
# What the doctor counts, against what is actually installed
opencode-hyperflow doctor --json
find .opencode/agents -maxdepth 1 -name '*.md' | wc -l
```

The recovery order is: **backup, then repair, then reopen.** Editing a file while a run holds the lock
is what produces the next corrupt state.

A failed install is not guessed at: the installer rolls back the files it created in that run and restores any overwritten file from its backup. If the rollback itself cannot complete, the result carries `partial: true` with the written paths, and `doctor` reports `PARTIAL_INSTALL_DETECTED`. Installer backups are `<file>.<ISO timestamp>.bak`; `uninstall --remove-backups` removes exactly those and leaves unrelated `.bak` files. Uninstall backs up `opencode.json` before editing it, removes the ownership record `.hyperflow/agent-models.json`, and leaves the rest of `.hyperflow/` in place.


## Observability

| Symptom | Cause | Fix |
|---|---|---|
| You need to know why a command was refused, or when a migration ran | Every refusal, transition, migration, and approval is appended to `.hyperflow/audit.log` as one JSON object per line | Read it as JSONL and filter by `event` — see the recipe below. Refusals are recorded as `workflow.command.blocked` with the blocker list in `details` |
| The telemetry summary is empty, or a metric shows "unavailable" | No events have been captured yet, or the events cannot determine that metric. Unmeasurable metrics are declared unavailable and never estimated | Work through a command that emits events and re-read the summary. Availability is per metric: one unavailable value does not invalidate the rest |
| The telemetry reader refuses the store | The event or summary format carries a version the package does not support | Upgrade the package, or keep the store as-is; the reader reports the incompatibility instead of misreading the data. Nothing is uploaded anywhere — telemetry is local-only |

```bash
# Latest refusals with their blockers
jq -c 'select(.event == "workflow.command.blocked") | {occurredAt, phase, details}' .hyperflow/audit.log | tail -5

# Phase transitions, most recent last
jq -c 'select(.event == "workflow.command.completed") | {occurredAt, phase}' .hyperflow/audit.log

# Migrations applied to this project
jq -c 'select(.event | test("migration"))' .hyperflow/audit.log

# Aggregated metrics (also printed in text by `opencode-hyperflow status`)
cat .hyperflow/telemetry/summary.json
```

An audit line has the shape `{ id, version, runId, event, phase, occurredAt, actor, details }`; a record written before the version field existed reads as version 1. The `actor` is
`user`, `agent`, `tool`, or `system`. The static telemetry report is generated on request from the
summary; it opens offline and needs no server or external asset.

### Doctor reports `OPENCODE_HOST_MINOR_MISMATCH`

The package declares an `@opencode/plugin` range outside the minor this release was audited against (2.3). The plugin may still load, but its host calls are only verified for 2.3.x. Pin the range to `~2.3.2`, or run the conformance suite against the newer minor before relying on it.

## Reporting a problem

Include:

```bash
opencode-hyperflow doctor --json
opencode-hyperflow status
cat .hyperflow/state.json
jq -c 'select(.event == "workflow.command.blocked")' .hyperflow/audit.log | tail -20
ls .hyperflow/verification/
```

State the package version, the host version, and whether the plugin registration check passed. Do not
paste secrets or the full contents of a proprietary PRD.

## Current shipped state

The package is version `1.0.0-rc`, targets OpenCode 2, and writes schema v1. The checks below exist and are measured.

| Area | Shipped today |
|---|---|
| Plugin loading | One OpenCode 2 definition registers tools, commands, skills, and hooks. |
| Plugin registration | Doctor reads the configuration, names the file, and checks the directory entry. |
| Package resolution | `install` and `doctor` fail when `.opencode/plugins/hyperflow` cannot resolve `opencode-hyperflow`; a refused install writes nothing. |
| Doctor counts | Measured from the files present; zero is reported as zero. |
| Doctor commands | Configured test/lint commands are executed and their failures reported; doctor is otherwise read-only. |
| Commands | 21 registered programmatically with kernel preflight. |
| Quality gates | All 16 gates plus the optional browser gate, with pass/fail/setup-required and evidence. |
| Task start | `hf_begin_task` refuses when the targeted test already passes. |
| Parallel runs | Dependency- and overlap-aware scheduler with serial/parallel loop modes; merge conflicts block and preserve the copy. |
| State recovery | Schema v1, one migration, corrupt state recovered into `BLOCKED` with the original preserved. |
| Configuration merge | Comments and unrelated keys preserved; writes `plugins`, reads a legacy `plugin` without duplication. |
| Partial installs | `install-recovery.json` records a failed run; the installer rolls back, and doctor reports `PARTIAL_INSTALL_DETECTED`. |

## See also

- [Migration and Upgrade Guide](migrations.md) — schema v1, plugin layout migration, rollback, compatibility matrix
- [The HyperFlow Plugin](plugins.md) — what a load registers and how the `plugins` entry is read
- [Command Reference](commands.md) — preconditions and artifacts for each `/hf-*` command
- [Safety and Permission Model](safety.md) — the approval kinds and the phase-scoped permission rules
- [Schemas and Data Contracts](schemas.md) — the record shapes behind the files named on this page
