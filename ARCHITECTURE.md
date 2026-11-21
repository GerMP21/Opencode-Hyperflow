# HyperFlow Architecture

> **Status: TARGET — HyperFlow v1.0 on OpenCode 2.**
> This page describes the architecture HyperFlow will have once the change `v1-parity-opencode-2` is implemented.
> It is written ahead of the code. The [Current shipped state](#current-shipped-state) section states what the released package does today and where the gap is.
> Plan of record: `openspec/changes/v1-parity-opencode-2/` — [`proposal.md`](openspec/changes/v1-parity-opencode-2/proposal.md) · [`design.md`](openspec/changes/v1-parity-opencode-2/design.md) · [`specs/`](openspec/changes/v1-parity-opencode-2/specs/) · [`tasks.md`](openspec/changes/v1-parity-opencode-2/tasks.md).

## The one-paragraph version

HyperFlow is an OpenCode plugin. The host's model does the thinking; HyperFlow provides the deterministic capability and the discipline — a set of tools that cannot hallucinate, a workflow kernel that owns the phase and the gates, prompt-configured agents that know their role, and a set of artifacts on disk that a later session can pick up. Nothing runs in the background, nothing phones home, and every artifact is a text file in your repository.

## Why this shape

Three constraints drove every architectural decision:

1. **The host is the orchestrator.** OpenCode already has a model, a session, an agent system, and a permission system. HyperFlow duplicates none of it. The model's job is judgement; HyperFlow's job is to make the judgement auditable.
2. **The artifacts are the product.** A workflow that leaves nothing behind is a conversation. Everything HyperFlow does lands in `.hyperflow/` as text, diffable, reviewable, and resumable.
3. **One seam to the host.** The host's API is young and will move. Exactly one layer of this codebase is allowed to know that OpenCode exists, so when the host changes, the blast radius is one directory.

## The execution model

```
You type: /hf-load-prd docs/prd.md
    ↓
┌─ HOST ────────────────────────────────────────────────┐
│  the command is invoked                               │
└───────────────────────────────────────────────────────┘
    ↓
┌─ HYPERFLOW ──────────────────────────────────────────┐
│  1. kernel preflight                                  │
│     phase legal? approvals present? gates in state?   │
│     ↓                                                  │
│     failed → return blockers, change nothing          │
│     passed ↓                                          │
│  2. switch to the owning agent                        │
│  3. send the packaged prompt body                     │
│  4. the agent calls deterministic tools                │
│  5. the tools read and write under .hyperflow/         │
│  6. the kernel advances the phase and audits it        │
└───────────────────────────────────────────────────────┘
    ↓
┌─ HOST ────────────────────────────────────────────────┐
│  the model reports back to you                         │
└───────────────────────────────────────────────────────┘
```

Step 1 is the load-bearing one. Today HyperFlow *asks* the model to call the right tools in the right order; in v1.0 the plugin *checks* before the model is engaged. That is the difference between a prompt convention and a guarantee.

## Layers

```
┌──────────────────────────────────────────────────────┐
│  src/plugin/        the ONLY layer that imports      │  ← host-aware
│                     @opencode/plugin                 │
│  ┌────────────┬─────────────┬───────────┬─────────┐  │
│  │ define.ts  │ runtime.ts  │ registries│ hooks.ts│  │
│  └────────────┴─────────────┴───────────┴─────────┘  │
└──────────────────────────────────────────────────────┘
                          │ pure calls
┌─────────────────────────▼────────────────────────────┐
│  src/workflows/commands/   the 21 command bodies     │  ← host-free
│  src/tools/                the 36 tool implementations│
│  src/core/                 artifacts, schemas, kernel │
└────────────────────────────────────────────────────────┘
                          │ reads/writes
┌─────────────────────────▼────────────────────────────┐
│  .hyperflow/            plain text, version-controlled│
└────────────────────────────────────────────────────────┘
```

**The rule:** `src/core`, `src/tools` and `src/workflows` never import the host SDK and never assume a host object. They take an options object and return a result. This is not architectural decoration — it is what keeps the test suite headless and what makes the port to a new host a one-directory change.

## The plugin seam

`src/plugin/` contains six units:

| Unit | Responsibility |
|---|---|
| `define.ts` | The plugin entry point: on load, register everything; on unload, release everything |
| `runtime.ts` | Resolve the project root, hold the artifact repository and workflow kernel, resolve host preferences |
| `tool-registry.ts` | The 42-entry tool table — the PRD's 36 plus six declared additions — registered under one namespace with converted argument schemas |
| `command-registry.ts` | The 21 commands, each with a kernel preflight before the model is engaged |
| `skill-registry.ts` | Skill content registered from the package rather than copied into the project |
| `hooks.ts` | Session context injection, permission assertions, the deploy guard |

### Registration model

| Extension point | How it is delivered | Why |
|---|---|---|
| **Tools** | One registry table, one namespace | A single table makes the tool count checkable and the argument shapes consistent; a file per tool made the count drift and let 20 wrappers diverge from their implementations |
| **Commands** | Registered programmatically | Preflight has to happen in code before the model runs; a prompt cannot refuse |
| **Skills** | Registered from packaged content | Skills are documentation for the model; there is no reason to copy them into the user's project |
| **Agents** | Installed files under `.opencode/agents/` | The host's agent API can list, get, update and remove agents but cannot add one — this is the one extension point that must be installed |
| **Plugin** | A directory entry, `.opencode/plugins/hyperflow/`, registered under the `plugins` config key | The host requires a local plugin path to name a directory; a legacy `plugin` key is still read so an upgrade does not double-register |

### The six PRD plugin modules

The PRD describes six plugin modules. In v1.0 they are six responsibilities inside one plugin rather than six files:

| PRD module | Becomes |
|---|---|
| `hyperflow-core` | The workflow kernel: state, phase transitions, gates, task and plan tracking |
| `hyperflow-router` | The command registry's agent binding |
| `hyperflow-context` | The session context injection and the phase context packs |
| `hyperflow-permissions` | The permission assertions and the phase-scoped policy |
| `hyperflow-checkpoints` | The approval kinds and their durable records |
| `hyperflow-telemetry` | The local event stream and its aggregation |

## The tool layer

A tool is a deterministic function over a resolved project root:

```ts
// shape, not exact code
async function tool(options: { targetDir: string; ... }): Promise<Result>
```

Four properties hold for every tool in v1.0:

- **Arguments are declared once.** The registry entry declares the arguments in zod; the adapter converts them for the host. There is no second declaration to drift.
- **Results have a stable shape.** Every tool returns a documented result, so the model and the verification report can both read it.
- **Refusals are structured.** A tool that cannot satisfy its preconditions returns a refusal naming the precondition, not an exception.
- **Tools never advance the phase.** Only the kernel does.

The one implementation tool that took JavaScript callbacks is replaced by three lifecycle tools — begin a task, record an attempt, complete a task — with the model performing the edits between calls. The first refuses to start when the targeted test already passes; the third stops after three failed attempts.

## The workflow kernel

The kernel is the authority on the workflow state:

```
        ┌──────────────┐
        │  EMPTY       │
        └──────┬───────┘
               ▼
        ┌──────────────┐   ┌──────────────┐
        │ INITIALIZED  │──▶│ STACK_UNKNOWN│
        └──────┬───────┘   └──────────────┘
               ▼
        ... PRD_CAPTURED → PRD_ATOMIZED → SPEC_DRAFTED ...
               ▼
        TASKS_READY → TEST_STRATEGY_READY → IMPLEMENTING
               ▼
        IMPLEMENTED → VERIFYING → VERIFIED → SHIP_READY → HANDOFF_READY
```

Four responsibilities:

1. **Legality.** A transition not in the table is refused. `BLOCKED → SHIP_READY` and `IMPLEMENTING → SHIP_READY` are refusals, not warnings.
2. **Preconditions.** Entering `IMPLEMENTING` requires a known stack, approved specs and plan, a current task, and any dependency approvals the task declares.
3. **Approvals.** Granted approvals are recorded durably and survive restarts.
4. **Audit.** Every transition, refusal and approval is appended to the audit log.

Commands never write a phase. There is a repository check that fails the build if a phase is assigned outside the core, because a gate that can be edited around is not a gate.

## The state and artifact layer

`.hyperflow/` is the single source of truth. It is deliberately **files**, not a database and not the host's plugin storage:

- Files are committable, diffable and reviewable — the PRD's core promise.
- Files are what the headless test suite reads.
- The host's plugin storage is opaque and lives outside the repository, so it cannot carry the workflow's durable state.

The artifact repository guarantees the write semantics: atomic writes (temp file plus rename), backups before destructive overwrite, a PID-owned lock with stale takeover, deterministic sequential IDs (`SPEC-0001`, `TASK-0001`), and duplicate rejection. Reads are cheap; writes are guarded.

## The safety model

Three layers, and they are not equally strong — the documentation says so plainly:

| Layer | What it does | Strength |
|---|---|---|
| **Kernel** | Refuses illegal transitions, unapproved destructive operations, and gates that are not satisfied | Strong — it is the only writer of the state |
| **Permission assertions** | Gate the destructive operations themselves: dependency install, file deletion, migration, commit | Strong — the operation does not happen without a grant |
| **Session context** | Tells the model the current phase, the active blockers and the next legal actions | Advisory — it informs, it does not prevent |

**The limit:** HyperFlow cannot stop the model from using the host's own edit and bash capabilities on application code. What it guarantees is that a bypass leaves the workflow visibly stuck — no evidence files, gates unsatisfied, shipping blocked — rather than silently producing a green report.

## What is deliberately absent

- **No hosted service, no daemon, no database.** The project state lives in your repository.
- **No deployment.** The release capability produces artifacts and instructions.
- **No forced test framework.** The test map adapts to the detected stack.
- **No duplicated host capability.** HyperFlow registers into the host's agent, command, tool and skill primitives rather than reimplementing them.
- **No background work.** Nothing runs when you are not looking.

## Current shipped state

| Area | Released today | Target (v1.0) |
|---|---|---|
| Host integration | The package exports no plugin factory, so the registered package exposes zero hooks; the seven plugin files use the OpenCode 1 signature and V1 hook names, which do not load on OpenCode 2 | One plugin on the OpenCode 2 contract, identity `hyperflow`, with a six-unit seam in `src/plugin/` |
| Layering | The asset wrappers import the host SDK and the package by name, so the tool layer is not host-free | One host-aware layer; everything else pure |
| Tool surface | 37 copied wrapper files for a 36-tool PRD inventory; 20 call the real functions with the wrong arguments or read fields that do not exist; the tree is copied, not compiled, so none was type-checked | One registry of 42 entries, arguments declared once, stable results, structured refusals |
| Commands | Prompt text that asks the model to behave, with no preconditions checked in code | Registered programmatically with a kernel preflight and blocker reporting |
| Kernel | Written, tested by one test, called by no command; six phases unreachable | The only writer of the phase; all 21 phases reachable |
| Asset trees | A shipped tree and a never-shipped stub tree, both maintained, with the inventory test asserting the stubs | One tree; the inventory test fails when an asset is a stub |
| Safety | Deploy denial is a substring match; 4 of 9 phase rules unenforced; 9 of 11 agents declare `edit: allow` against an "ask" default | Ten approval kinds, phase-scoped rules, deploy denied outright |
| Doctor | Fabricates counts by reporting the larger of the real count and a fixed minimum | Reports measured counts |

## See also

- [README.md](README.md) — installation, the command surface, the gates, and the gap to today
- [docs/architecture.md](docs/architecture.md) — the same architecture, in operational detail
- [docs/schemas.md](docs/schemas.md) — every artifact and record format
- [docs/safety.md](docs/safety.md) — permissions, approvals, and the honest boundary
- [openspec/changes/v1-parity-opencode-2/design.md](openspec/changes/v1-parity-opencode-2/design.md) — the fifteen design decisions behind this architecture
