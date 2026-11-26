# Architecture

> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the architecture shipped in package version `1.0.0-rc`.
> The **Current shipped state** section at the end states what the package ships today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

HyperFlow is a structured workflow system for software change. It turns a PRD or a bug report into specs, questions, decisions, a plan, a task graph, tests, code, verification evidence, and release artifacts — and it refuses to let a project skip a step.

HyperFlow is not an agent runtime and not a service. The host model does the reasoning and the editing. HyperFlow supplies the deterministic tools, the prompt-configured agents, the command bodies, and the skills, and it owns the durable state those actions must agree with. Nothing runs in the background, nothing phones home, and every artifact is a text file in the repository.

## Why this shape

Three constraints drove every architectural decision:

1. **The host is the orchestrator.** OpenCode already has a model, a session, an agent system, and a permission system. HyperFlow duplicates none of it. The model's job is judgement; HyperFlow's job is to make the judgement auditable.
2. **The artifacts are the product.** A workflow that leaves nothing behind is a conversation. Everything HyperFlow does lands in `.hyperflow/` as text, diffable, reviewable, and resumable.
3. **One seam to the host.** The host's API is young and will move. Exactly one layer of this codebase is allowed to know that OpenCode exists, so when the host changes, the blast radius is one directory.

## Execution model

The division of labour is the whole architecture in one paragraph:

- **The host owns turns, permissions and approvals.** OpenCode 2 runs the model loop: it owns model turns, sessions, permission prompts, and approval decisions, and it produces the text and edits. HyperFlow never starts a private model process and never shells out to a second model. The plugin may *drive host-owned sessions* — for `/hf-loop --serial` and `--parallel N` it creates a child session bound to a working directory, sends it the task instruction, and waits for it to go idle — but every turn, permission and approval still belongs to the host.
- **HyperFlow supplies determinism.** Every operation that must produce the same artifact from the same inputs is a tool. Tools read and write `.hyperflow/` through one repository layer, validate their inputs, and return evidence.
- **HyperFlow supplies prompts as packaged content.** Agents are markdown definitions installed into the project because the host cannot add agents at runtime. Command bodies and skills are packaged with the plugin and registered from that content, so a project does not accumulate copies.
- **HyperFlow owns the phase.** No command, tool, or model turn writes `state.phase`. The workflow kernel does, after checking that the transition is legal and the preconditions hold.
- **Verification is three modules, not one function.** `hf_verify_project` owns setup, report assembly, the state write, and the workspace roll-up; `src/tools/verification-gates.ts` evaluates the sixteen gates plus the optional browser gate; `src/tools/verification-support.ts` holds the gate-config reader, the evidence writer, and the parsers they share. Keeping the three separate is what stops the tool file from becoming the place every gate is edited.
- **HyperFlow owns selection, scheduling and verification.** The scheduler decides which tasks may run together from dependencies and file overlap, verifies each worker's result before advancing, and stops new dispatch after a failure. It never grants an approval: a pending request is recorded and reported for the user to resolve.

### Serial and concurrent task execution

```
/hf-loop --serial                 /hf-loop --parallel N
  one ready task at a time          up to N disjoint tasks in isolated copies
        │                                    │
        ▼                                    ▼
  host child session                 host child sessions (concurrent)
  (project tree)                     (one copy each, same base revision)
        │                                    │
        ▼                                    ▼
  verify: graph completed +          verify each: graph completed +
  last attempt green                 last attempt green
        │                                    │
        ├─ pass → next task                ├─ pass → merge by task id → next batch
        └─ fail → stop dispatch            └─ fail → drain in-flight, stop dispatch
```

The host supplies the session API; the plugin drives it. A run with no session driver refuses with `EXECUTOR_REQUIRED` rather than pretending to implement anything. Both modes stop at the implementation boundary and never run `/hf-verify` or `/hf-review` themselves.

```
┌──────────────────────────────────────────────────────────────────────────┐
│ OpenCode 2 host                                                          │
│  model loop · session context · permission prompts · command dispatch     │
└───────────────┬───────────────────────────────┬──────────────────────────┘
                │ loads at startup              │ invokes /hf-*, calls hf_*
┌───────────────▼───────────────────────────────▼──────────────────────────┐
│ src/plugin/ — the only host-aware layer                                   │
│  define.ts · runtime.ts · tool-registry.ts · command-registry.ts          │
│  skill-registry.ts · hooks.ts                                             │
└───────────────┬──────────────────────────────────────────────────────────┘
                │ plain function calls, no host types
┌───────────────▼──────────────────────────────────────────────────────────┐
│ Pure layers                                                               │
│  src/core/      schemas · workflow kernel · artifacts · scheduler         │
│  src/tools/     36 deterministic (options) → result functions             │
│  src/workflows/ 21 kernel-mediated command implementations                │
└───────────────┬──────────────────────────────────────────────────────────┘
                │ atomic writes, locks, backups, audit
┌───────────────▼──────────────────────────────────────────────────────────┐
│ .hyperflow/ — committable, diffable, readable without the host            │
└──────────────────────────────────────────────────────────────────────────┘
```

## Layering and the host seam


`src/plugin/` is the only layer permitted to import `@opencode/plugin`. Everything below it is a pure function of `(options, resolved project root)` and knows nothing about sessions, hooks, or host schemas.

| Layer | Path | Imports the host SDK | Responsibility |
|---|---|---|---|
| Plugin entry | `src/index.ts` | No | Export the plugin definition built in `src/plugin/define.ts` — identity `hyperflow`, one `setup` function. Nothing else public. |
| Host adapter | `src/plugin/` | **Yes — only here** | Resolve the project root, build shared repository and kernel handles, convert zod argument schemas, shape host tool and command results, register and tear down hooks. |
| Core | `src/core/` | No | Phase table and transitions, state and artifact schemas, migrations, artifact repository, scheduler, gate aggregation. |
| Tools | `src/tools/` | No | Deterministic operations over a project root: read, measure, generate, write through the repository. |
| Commands | `src/workflows/commands/` | No | One implementation per `/hf-*`, each with a preflight and a kernel transition request. |
| Installer and CLI | `src/installer/`, `src/cli.ts` | No | Filesystem installation of agents, configuration merge, doctor, init, status, export. |
| Assets | `src/assets/` | Not applicable | Agent definitions, command prompt bodies, skill content. Content, not code. |

Why the rule exists:

1. **Host churn has one blast radius.** The OpenCode API is young and partly experimental. When a host domain changes, one file changes, not thirty.
2. **The core stays testable without a host.** The headless suite exercises phases, gates, tools, and artifacts with no OpenCode process running.
3. **The divergence class disappears.** The V1 asset wrappers imported the package by name from a copied tree and were never compiled, which is how twenty of them came to call real functions with the wrong arguments. A registry plus one seam makes that a build error.

The rule is enforced, not aspirational: a repository check fails the build when a file outside `src/plugin/` imports a host module, and a second check fails when `phase` is assigned outside `src/core/`.

## Target directory layout


```
src/
├── index.ts                 # Plugin.define({ id: "hyperflow", setup }) — the only public entry
├── plugin/                  # the ONLY layer that imports @opencode/plugin
│   ├── define.ts            # setup(): register tools, commands, skills, hooks; return cleanup
│   ├── runtime.ts           # root resolution, repository + kernel handles, host preferences
│   ├── tool-registry.ts     # { name, description, args, handler } entries → host tool namespace
│   ├── command-registry.ts  # 21 commands → host commands, each with kernel preflight
│   ├── skill-registry.ts    # skill content → host skills
│   └── hooks.ts             # session context banner, permission assertions, deploy guard
├── core/                    # pure; unchanged in spirit
│   ├── artifacts/           # repository, atomic writes, locks, backups, audit, id allocation
│   ├── schemas/             # phases, transitions, gates, state, migrations (v1 → v2)
│   ├── workflow/            # kernel: transitions, preconditions, approvals, gate aggregation
│   └── scheduler.ts         # dependency + conflict aware grouping
├── tools/                   # pure (options) → result
├── workflows/commands/      # 21 kernel-mediated command implementations
├── installer/               # agents-only install/uninstall, truthful doctor, conflict policy
├── cli.ts                   # install, uninstall, doctor, init, status, export
└── assets/
    ├── agents/*.md          # 16 — the only files installed into a project
    ├── commands/*.md        # 21 prompt bodies — packaged, not installed
    └── skills/*/SKILL.md    # 34 — packaged, not installed
```

Deleted by the same change: `src/templates/` (never shipped, entirely stubbed), `src/assets/opencode/tools/` (the 37 divergent wrappers), `src/assets/opencode/plugins/` (V1 plugin stubs), `src/agents/` (duplicate of the command behaviour), and `tests/templates/inventory.test.ts` (the test that asserted the stubs).

## Command execution, end to end


A command is not a markdown file the model interprets. It is a registered host command whose `execute` runs TypeScript before the model sees anything.

```
user types /hf-implement
  ↓
command-registry resolves the command
  ↓
preflight (no writes yet)
  ├── phase legality: is this command legal in the current phase?
  ├── approvals: does it need a grant that is absent?
  └── gate state: is a required gate failing?
  ↓ blocked ──► return { phase, blockers[], nextLegalAction } ; nothing changed
  ↓ passes
switch to the command's owning agent
  ↓
send the packaged prompt body + the current task context
  ↓
model works; calls hf_* tools
  ↓
tools validate arguments → run pure core → write artifacts via the repository
  ↓
command requests a kernel transition
  ↓
kernel re-checks preconditions, writes state.json atomically, appends the audit event
  ↓
result carries phase, artifacts written, evidence paths
```

Two properties follow from doing preflight in code rather than in prose:

- A command that cannot legally run **cannot half-run**. A prompt can only ask the model to be careful; a preflight can return blockers and write nothing.
- A refusal is **repeatable and inspectable**: same invocation, same blockers, project unchanged.

The boundary is honest: the model still has the host's own edit and bash tools on application code. HyperFlow does not pretend to intercept them all. It makes every phase transition and every gate artifact kernel-gated, so a bypass leaves the workflow visibly stuck — the phase does not advance, and shipping stays blocked.

## Tool registry model


All tools live in one table. Adding a source file does not add a tool; adding a registry entry does.

```ts
interface ToolEntry<A extends z.ZodType> {
  name: string;                                  // one namespace, e.g. hf_run_tests
  description: string;                           // what the host shows the model
  args: A;                                       // declared once, in zod
  handler: (args: z.infer<A>, ctx: ProjectContext) => Promise<ToolResult>;
}
```

| Property | Contract |
|---|---|
| Count | 36 entries, matching the PRD's named tool list exactly. |
| Registration | One host call at plugin load, under the HyperFlow namespace. No per-file wrappers, no duplicate names. |
| Arguments | Declared once in zod; converted with `z.toJSONSchema()` for the host, so the host and the tool enforce the same schema. An undeclared or missing argument is rejected before the handler runs. |
| Results | A stable envelope (`ok`, `tool`, `status`, `evidence`, plus tool-specific payload). A refusal uses the same outer fields as a success. |
| Refusals | Structured, never thrown: current phase, unmet precondition, next legal action. Nothing is written. |
| Phase writes | Tools cannot set `state.phase`. A state-writing payload containing a phase is refused and names the kernel as the required path. |
| Evidence | Any tool that writes an artifact or runs a command reports its path, identifier, and status. A tool with no evidence says so. |
| Lifecycle | Implementation is three deterministic tools — begin a task, record an attempt, complete a task — replacing the callback-driven `hf_implement_task`. Completion requires recorded red-phase evidence; exceeding the repair bound blocks the task. |
| Contract test | Every entry is invoked against a fixture project root. A wrong argument shape or a wrong result field fails the build. |

Argument validation is the reason the registry exists. The shipped V1 wrappers passed a string where an options object was expected and read fields the implementation never returned, and nothing compiled them. One declaration per tool, exercised by one contract test, removes the class rather than the instances.

## Artifact repository

`.hyperflow/` is written through one repository, not by ad-hoc `fs.writeFile` calls. The repository provides five guarantees:

| Guarantee | Behaviour |
|---|---|
| Atomic writes | Content is written to a temporary file in the destination directory and renamed into place. A failed write leaves the previous file intact and removes the temporary file. |
| Validation | JSON is validated against its zod schema before it replaces anything; Markdown is validated by frontmatter schema. |
| Backups | Overwriting an existing artifact creates a backup first. Restoring a backup is an explicit operation, not an implicit one. |
| Locks | A PID-and-token lock file guards state mutation, with an expiry so a killed process cannot lock a project forever. |
| Audit | Every state write and every refused destructive operation appends an event to `.hyperflow/audit.log`. The log is append-only. |
| Deterministic IDs | Identifiers are allocated from the artifact counters and the IDs already on disk, so the same project history yields the same sequence. Filename and frontmatter ID must match. |

The practical consequence: `.hyperflow/` can be committed, diffed, reviewed, and read by a human without running HyperFlow. That property is a precondition for the headless test suite and a product promise, not an implementation detail.

## State model and phase authority

State lives in `.hyperflow/state.json` and nowhere else. The host's plugin storage is opaque and uncommittable, so it holds at most two preferences (telemetry consent, last doctor run) and never workflow state.

```
command or tool
  ↓ asks
workflow kernel
  ├── is the transition in the legal table?
  ├── are the phase preconditions satisfied? (stack known, specs approved, plan approved,
  │   current task set, required dependency approvals present)
  ├── does an approval need to exist and does it?
  ↓ all satisfied
repository.writeState() → backup → atomic write → audit event
```

Rules the kernel enforces:

1. Exactly one phase value at a time, always one of the 21 phases.
2. The kernel is the only writer of `state.phase`. A repository check fails the build on any other assignment.
3. A transition absent from the legal table is refused. The table is an allowlist keyed by target phase, not a list of exceptions. It must always refuse at least: `SPEC_DRAFTED → IMPLEMENTING`, `PLAN_DRAFTED → SHIP_READY`, `PLAN_REJECTED → TASKS_READY`, `IMPLEMENTING → SHIP_READY`, `BLOCKED → SHIP_READY`, `STACK_UNKNOWN → PLAN_DRAFTED`.
4. A refused transition leaves the phase unchanged and is recorded with the attempted target.
5. Blockers are returned, not thrown: the caller gets the current phase, the blocking reasons, and the next legal action.

The table lives in `src/core/schemas/transitions.ts`. Each entry lists the phases that may attempt its target, identity included, so an idempotent re-run is not a special case. `EMPTY` is a source for the phases a command can begin from, because a fresh project may enter at any command's entry phase. `INITIALIZED` and `BLOCKED` are enterable from every phase: a full reset returns the project to its initial state, and a failing command records the block in place. `BLOCKED` may recover to any phase except `SHIP_READY` and `HANDOFF_READY`, so release still passes through verification. Three targets — `IMPLEMENTING`, `VERIFIED`, and `SHIP_READY` — accept the attempt broadly so the finer gate can name the missing stack, approval, task, or source phase rather than returning a generic refusal.

Every one of the 21 phases is reachable, including `SHIP_READY` and `HANDOFF_READY`, because `/hf-ship` and `/hf-handoff` are real commands that request those transitions. The full phase list, the approval kinds, and the state fields are specified in [Schemas](schemas.md).

## Target `.hyperflow/` tree


```
.hyperflow/
├── state.json                  # phase, workspace, approvals, counters, gates, metrics
├── audit.log                   # append-only audit events
├── prd/
│   ├── source.md               # raw ingested PRD
│   ├── index.json              # section → artifact index
│   └── extracted-summary.md
├── specs/SPEC-*.md
├── questions/Q-*.md
├── decisions/DEC-*.md
├── plans/PLAN-*.md             # every version preserved; supersede chain in frontmatter
├── active-plan.md              # regenerated mirror of the active plan
├── architecture/ARCH-*.md
├── contracts/                  # openapi.yaml, graphql.schema, protobuf/
├── tasks.json
├── task-dag.mmd
├── test-map.json
├── quality-gates.json
├── quality-report.json
├── verification/
│   ├── unit.log
│   ├── integration.log
│   ├── bdd.log
│   ├── fuzz.log
│   ├── ablation.log
│   ├── coverage.json
│   ├── review.md
│   └── security-review.md
├── telemetry/                  # append-only event store + summary.json + static report
├── scheduler/                  # one run record per parallel execution
├── ablation/                   # one record per ablation run
├── ci/                         # github-actions.yml, gitlab-ci.yml — generated, not deployed
├── release.md
├── rollback.md
└── handoff.md
```

Every directory in this tree is registered in the installer's directory list and the shared bootstrap, so a fresh install produces the whole structure and a later command never has to invent a missing directory.

## Host domains the plugin uses


| Domain | What HyperFlow does with it | Why |
|---|---|---|
| Plugin lifecycle | `Plugin.define` at load; return a cleanup function on teardown | One registration point, no duplicate hooks after a reload, no state written during teardown. |
| Tools | Registers the 36-entry registry under one namespace | The only way the model can run deterministic HyperFlow operations. |
| Commands | Registers all 21 `/hf-*` commands with name, description, owning agent, and an `execute` that preflights | Preconditions must be checked in code before a model turn. |
| Skills | Registers 34 PRD skills plus 3 project extensions (`prd-atomization`, `tdd-workflow`, `workflow-gates`) from packaged content | Skills work without copying directories into the project. |
| Agents | Reads the host's agent list; agents themselves are **installed files** | The host agent API can list, get, update, and remove agents but cannot add one. |
| Session context | Injects current phase, active blockers, and next legal actions, plus the effective permission rules | A resumed session must start from the real state, not from the model's guess. |
| Permissions | Asserts approval before destructive operations; denies deploy in every phase | Safety posture is enforced at the seam, in one place. |
| Events | Subscribes to the session events it needs; releases every subscription on unload | Context injection and permission assertions follow the session. |
| Storage | At most two preferences: telemetry consent, last doctor run | Workflow state stays in `.hyperflow/`; storage is opaque and uncommittable. |
| Browser automation | Registers a browser automation server only when the host supports one and the project has a browser stack | Browser E2E is optional evidence; HyperFlow bundles no driver. |

### Safety posture

One posture in every phase:

| Operation | Rule |
|---|---|
| Read | Allowed without a prompt. |
| Edit | Ask. |
| Shell command | Ask. |
| Dependency install | Ask, and record the approval kind. |
| File deletion | Ask, scoped to the paths the grant covers. |
| Migration | Ask, and record the approval kind. |
| Commit | Ask, and record the approval kind. |
| Deploy | **Denied in every phase**, approval or not. Release produces artifacts and instructions only. |

Phase-scoped path rules narrow this further: PRD ingestion, spec, and planning phases may write `.hyperflow/` artifacts but not application code; implementation, bugfix, and refactor phases may edit application code only after their test precondition is met. Refusals never advance the workflow — a project that cannot proceed becomes `BLOCKED` with the reason on record.

## Multi-repository workspaces


Multi-repo is one project, one `.hyperflow/`, one task graph — not one workflow tree per repository with a federation layer.

- The state gains a workspace manifest: each repository has an id, a root, a role, and its own detected languages and frameworks. Exactly one repository is primary.
- A task names its repository. The scheduler refuses a task naming a repository that is not registered, and never dispatches work into a repository the task does not name.
- Evidence and gate results are written in the repository that produced them. The primary repository holds the aggregate report at `.hyperflow/verification/workspace-gates.json`, with every gate attributed to its repository. Project-wide artifacts — state, specs, plans, questions, decisions, and the task graph — stay in the primary repository, because they describe the project rather than one repository.
- Stack detection runs per repository and reports separately; it does not merge two stacks into one answer.
- A single-repository project keeps `project.root`, gets a manifest describing that one repository as primary, and behaves exactly as before.

## Extension points

| To add | Do this | Do not |
|---|---|---|
| A tool | Add one `ToolEntry` to the registry with zod arguments and a typed result; add it to the contract test's fixture exercise | Add a file to an asset tree and expect it to be exposed |
| A command | Add one implementation in `src/workflows/commands/`, declare its owning agent, register it with a preflight, and route its phase change through the kernel | Write `state.phase` from the command |
| An agent | Add `src/assets/agents/<name>.md` with frontmatter and substantive content | Rely on the host to add an agent at runtime |
| A skill | Add `src/assets/skills/<name>/SKILL.md`; the skill registry resolves it by name | Install a skill directory into the project |
| A quality gate | Add it to the gate set with its required-ness and, where it applies, a threshold or maximum; give it an evidence path and a pass/fail/setup-required fixture | Report a gate as passing because its input file exists |
| An adapter | Add detection in `src/adapters/` and update the test-selection matrix, with a fixture | Special-case a stack inside a command |

## What is explicitly not in the architecture

- **No hosted service.** Nothing leaves the project. Telemetry is a local JSONL file, a local summary, and a static HTML report.
- **No background daemon.** HyperFlow runs inside the host's request; nothing keeps running after a command returns.
- **No database.** `.hyperflow/` files are the store.
- **No deployment.** HyperFlow never deploys, publishes, tags, or creates a release. It generates CI configuration, release notes, a rollback plan, and checklists; the actions remain instructions behind an explicit approval.
- **No second agent runtime.** HyperFlow starts no model process and keeps no session store of its own. When `/hf-loop --serial` or `--parallel` needs a worker, it drives a host-owned session bound to the task's working directory; the host still owns the turn, the permissions and the approvals.
- **No OpenCode 1 support.** The V1 plugin signature and V1 hook names are not implemented, not shimmed, and not detected at runtime beyond a diagnostic.
- **No browser driver.** Browser automation is a host capability plus an optional gate; HyperFlow installs no browser stack.
- **No CI platform.** Generated pipelines are configuration. HyperFlow does not become a pipeline runner.

## Diagrams

Three generated diagrams sit beside this page; `scripts/diagrams/gen_hyperflow_svg.py` regenerates them.

- [Overview](diagrams/hyperflow-overview.svg) — the product on one page.
- [Architecture](diagrams/hyperflow-architecture.svg) — the layers, the host seam and the artifact repository.
- [User flow](diagrams/hyperflow-user-flow.svg) — the journey from product intent to release artifacts.

## Current shipped state

The package ships the v1.0 feature set as version `1.0.0-rc` on OpenCode 2. The `1.0.0` release is cut when the release gate passes.

| Area | Shipped today |
|---|---|
| Plugin loading | `Plugin.define({ id: "hyperflow", setup })` registers the tool registry, 21 commands, 37 skills, and the session/tool hooks; teardown releases every registration. |
| Host SDK | `@opencode/plugin` 2.x only; `src/plugin/` is the only layer that imports it; the V1 asset stubs are gone. |
| Tools | One registry of 43 entries under the `hyperflow` namespace; arguments declared once in zod; a contract test exercises every entry. |
| Commands | 21 registered programmatically; each has a packaged prompt body, a kernel preflight, a declared phase set, and an owning agent; the plugin switches to that agent after preflight. |
| Phase authority | The kernel is the only writer of `state.phase`; all 21 phases are reachable; illegal transitions are refused and audited. |
| Agents and skills | 16 agents installed as files under `.opencode/agents/`; 37 skills and 21 command bodies registered from packaged content; nothing else is copied. |
| State | Schema v1 (`state.json`, `tasks.json`, `test-map.json`, `quality-gates.json`, `quality-report.json`); multi-repo data lives in the v1 `.hyperflow/workspace.json` manifest, not in state. |
| Gates | All 16 gates plus the optional browser gate, with required-ness, threshold/maximum, per-gate duration and evidence, and setup-required distinct from failed. |
| Execution | `/hf-loop` supports the one-task default, `--serial [N]`, and `--parallel N`; workers are host-owned sessions; the scheduler verifies each worker before advancing. |

## See also

- [Schemas](schemas.md) — the exact field-level contract for `state.json` v2, gates, tasks, plans, and the telemetry, scheduler, and ablation records.
- [Command Reference](commands.md) — all 21 `/hf-*` commands, their preconditions, and the artifacts each produces.
- [Tools Reference](tools.md) — the `hf_*` surface: arguments, results, and refusal behaviour.
- [Safety and Permission Model](safety.md) — the approval kinds, phase-scoped write rules, and the deploy denial.
- [Agents](agents.md) — the 16 installed agents and the phase each one owns.
- [Skills](skills.md) — the packaged skill set and when each skill is loaded.
- [Plugins](plugins.md) — plugin registration, configuration keys, and teardown behaviour.
- [Migration and Rollback Guide](migrations.md) — schema upgrades, including the v1 → v2 state migration and `BLOCKED` recovery.
- [Troubleshooting](troubleshooting.md) — install, registration, and blocked-state diagnostics.
