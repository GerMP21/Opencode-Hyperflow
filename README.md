![HyperFlow: structured workflow automation for OpenCode](.github/assets/hyperflow-banner.jpg)

# OpenCode HyperFlow

> [!WARNING]
> **Still in development.** HyperFlow is a release candidate (`1.0.0-rc`), not a stable release. Commands, configuration, and artifact formats may change before `1.0.0`, and you may run into bugs. Windows support is new and still being tested. Commit or back up your work before using it on a real project.

**Structured workflow automation for OpenCode.** HyperFlow turns a PRD into a gated, auditable engineering workflow — atomic specs, an approved plan, a task graph, test-first implementation, and a verification report — with every artifact committed to your repository and every destructive step behind an approval.

> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the v1.0 feature set shipped in the `1.0.0-rc` package; the stable `1.0.0` release follows the release-branch matrix.
> The [Current shipped state](#current-shipped-state) section states exactly what the package ships today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — [`proposal.md`](openspec/changes/archive/2026-11-24-v1-parity-opencode-2/proposal.md) · [`design.md`](openspec/changes/archive/2026-11-24-v1-parity-opencode-2/design.md) · [`specs/`](openspec/changes/archive/2026-11-24-v1-parity-opencode-2/specs/) · [`tasks.md`](openspec/changes/archive/2026-11-24-v1-parity-opencode-2/tasks.md).

## Overview

HyperFlow is an **OpenCode plugin**. It extends the host through the host's own extension points:

| Extension point | What HyperFlow provides |
|---|---|
| **Commands** | 21 `/hf-*` commands, registered programmatically, each with preconditions checked in code before the model runs |
| **Agents** | 16 prompt configurations, installed into `.opencode/agents/` |
| **Tools** | 43 registry entries (the PRD's 36 plus seven declared additions) in one registry, under one namespace |
| **Skills** | 34 playbook modules plus 3 project extensions, registered from packaged content |
| **Plugins** | One plugin, identity `hyperflow`, that wires the above together |

The host's model is the orchestrator. HyperFlow supplies the deterministic capability and the discipline:

```
You type: /hf-load-prd docs/prd.md
    ↓
HyperFlow checks the workflow state — is the phase legal, are the approvals present?
    ↓
The prd-ingestor agent is engaged with the command's prompt body
    ↓
It calls deterministic tools: hf_ingest_prd, hf_atomize_prd, hf_write_atomic_spec
    ↓
Artifacts land in .hyperflow/ — SPEC-0001.md, Q-0001.md, DEC-0001.md
    ↓
The workflow kernel advances the phase and records the transition
    ↓
You get: "PRD ingested. 12 specs, 3 questions, 2 decisions created."
```

## Requirements

- **OpenCode 2.x** (developed against 2.3.0). OpenCode 1.x is not supported — v1 plugin implementations do not load there.
- **Node.js 20+** for the package CLI.
- **Dependencies.** The package declares `zod` and the OpenCode plugin SDK (`@opencode/plugin`) as its runtime dependencies, and installing `opencode-hyperflow` installs both. Your project adds one dependency: `opencode-hyperflow` itself.

## Installation

Add the package to the project, then run the installer:

```bash
npm install --save-dev opencode-hyperflow
npx opencode-hyperflow install
```

The two steps are not interchangeable. The plugin directory the installer registers re-exports `opencode-hyperflow`, so the host resolves the package from your project. Without it the registration loads into nothing. The installer checks this and refuses, naming the command above, rather than writing a registration the host cannot load. A project that already has the dependency can run the `npx` form on its own.

The installer:

1. Writes the 16 agent files to `.opencode/agents/`.
2. Writes each agent's model to `agents.<name>.model` in your `opencode.json` (see [Model presets](#model-presets)).
3. Registers the plugin in your `opencode.json` under the `plugins` key, as a directory entry pointing at the installed plugin folder.
4. Creates the `.hyperflow/` artifact tree.
5. Never overwrites anything without a backup or an explicit `--force`.
6. Verifies that `.opencode/plugins/hyperflow` can resolve `opencode-hyperflow`, and stops before writing anything when it cannot.

Everything else — commands, tools, skills — is registered by the plugin itself, so nothing else is copied into your project.

**Package contents.** The published tarball contains `dist/` (compiled JavaScript, type declarations, source maps, and one asset tree under `dist/assets`), `README.md`, `docs/`, `examples/`, `LICENSE`, and `CHANGELOG.md`. The repository source tree, tests, fixtures, and scripts are not published. The current tarball is about 550 kB packed and 2.4 MB unpacked.

```bash
npx opencode-hyperflow install --dry-run   # show what would happen, write nothing
npx opencode-hyperflow install --preset free   # free models for CI or demos
npx opencode-hyperflow install --allow-unresolved  # finish even if the package cannot resolve
npx opencode-hyperflow doctor              # verify the installation
npx opencode-hyperflow init                # create the .hyperflow/ tree and detect the stack
npx opencode-hyperflow status              # report phase, blockers and next action
npx opencode-hyperflow metrics --html      # write the local workflow report
npx opencode-hyperflow export              # bundle the artifacts for another tool
```

`--global` targets `~/.config/opencode`. The host still resolves `opencode-hyperflow` from the installed plugin directory, so a global install works only when the package resolves from that target; the project-local install is the default for a reason. `--allow-unresolved` writes the registration while leaving `doctor` failing until the dependency is added; it exists for a deliberate offline install, not as a shortcut.

The doctor reports **measured** counts — never a floor, never a guess.

### Model presets

The installer ships four presets: `opencode-go` (default), `openai`, `free`, and
`none`. A preset maps every installed agent to a model plus an optional variant;
the installer writes the host reference (`provider/model#variant`) into
`opencode.json`. The agent files themselves never declare a model.

| Preset | Models | Use |
|---|---|---|
| `opencode-go` (default) | OpenCode Go subscription lineup | Best cost/quality mix on the Go subscription |
| `openai` | `gpt-6.1-sol`, `gpt-6-luna`, `gpt-6-astra` | Projects authenticated against an OpenAI provider |
| `free` | `beam-free`, `hy4-flash-free` | CI, demos, zero-cost runs |
| `none` | none; removes HyperFlow's assignments | Let the host resolve every agent |

```bash
npx opencode-hyperflow install                     # opencode-go
npx opencode-hyperflow install --preset openai
npx opencode-hyperflow install --preset free
npx opencode-hyperflow install --preset none       # remove HyperFlow's assignments
```

<details>
<summary>opencode-go role mapping</summary>

| Agent | Model |
|---|---|
| `hyper-conductor` | `opencode-go/qwen4-max#high` |
| `spec-architect` | `opencode-go/kimi-k3.1-pro#high` |
| `prd-ingestor` | `opencode-go/deepseek-v4.1-flash#high` |
| `planning-master` | `opencode-go/qwen4-max#high` |
| `task-slicer` | `opencode-go/deepseek-v4.1-flash#low` |
| `bdd-writer` | `opencode-go/deepseek-v4.1-flash#low` |
| `test-strategist` | `opencode-go/glm-5.3#high` |
| `build-engineer` | `opencode-go/deepseek-v4.1-flash#high` |
| `review-sentinel` | `opencode-go/deepseek-v4-pro#high` |
| `security-auditor` | `opencode-go/deepseek-v4-pro#max` |
| `fuzz-smith` | `opencode-go/deepseek-v4.1-flash#high` |
| `ablation-analyst` | `opencode-go/deepseek-v4.1-flash#low` |
| `product-interviewer` | `opencode-go/qwen4-max#low` |
| `docs-librarian` | `opencode-go/minimax-m3.1-flash#low` |
| `release-guardian` | `opencode-go/glm-5.3#high` |
| `context-steward` | `opencode-go/minimax-m3.1-flash#low` |

</details>

To override one agent, edit its model in `opencode.json`. HyperFlow records what
it wrote in `.hyperflow/agent-models.json`: values it owns follow the preset on
the next install, and values you change are preserved.

If you hand-edit an installed agent file, the installer keeps your version and
stages the incoming one beside it as `<file>.new`. Adopt it with `--force`, which
keeps a backup of your edit. `npx opencode-hyperflow doctor` lists each agent's
effective model and its source (`preset`, `override`, or `inherit`).

## The workflow

Twenty-one phases, and the workflow kernel is the only thing that may change them:

```
EMPTY → INITIALIZED → STACK_UNKNOWN → STACK_SELECTED
      → PRD_CAPTURED → PRD_ATOMIZED
      → SPEC_DRAFTED → SPEC_CONFIRMED | SPEC_BLOCKED
      → PLAN_DRAFTED → PLAN_CONFIRMED | PLAN_REJECTED
      → TASKS_READY → TEST_STRATEGY_READY
      → IMPLEMENTING → IMPLEMENTED
      → VERIFYING → VERIFIED → SHIP_READY → HANDOFF_READY
```

Illegal transitions are refused: `SPEC_DRAFTED → IMPLEMENTING`, `PLAN_DRAFTED → SHIP_READY`, `PLAN_REJECTED → TASKS_READY`, `IMPLEMENTING → SHIP_READY`, `BLOCKED → SHIP_READY`, `STACK_UNKNOWN → PLAN_DRAFTED`. When a command cannot legally proceed, it returns the blockers and changes nothing.

## Commands

21 commands, and the surface stays at 21 — features extend existing commands rather than adding new ones.

| Command | What it does |
|---|---|
| `/hf-init` | Detect the stack (or ask for it) and create the artifact tree |
| `/hf-load-prd <path>` | Ingest a PRD and atomize it into specs, questions and decisions |
| `/hf-spec <text>` | Turn freeform text into atomic specs |
| `/hf-clarify` | Resolve open questions into recorded decisions |
| `/hf-plan` | Produce a stack-aware technical plan mapped to every confirmed spec |
| `/hf-replan <feedback>` | Create a new plan version, with a comparison against the previous one |
| `/hf-tasks` | Build the atomic, dependency-aware task graph |
| `/hf-testmap` | Choose the test tooling for the detected stack |
| `/hf-implement [task]` | Run the red-green-repair loop for one task |
| `/hf-next` | Select and show the next ready task |
| `/hf-loop [--serial [N] \| --parallel N]` | Advance across tasks: one-task starter by default, serial with an optional cap, or concurrent; verifies each worker and requests (never grants) approvals |
| `/hf-verify` | Evaluate the 16 quality gates and write the verification report |
| `/hf-fuzz [mode]` | Run a bounded property/fuzz smoke over the input space |
| `/hf-ablate [target]` | Check that the tests would actually catch a removed behaviour |
| `/hf-review` | Produce an evidence-derived review |
| `/hf-ship` | Produce the release artifacts and instructions — never deploys |
| `/hf-status` | Report the phase, blockers, questions and task lists |
| `/hf-handoff` | Write the compact handoff a later session continues from |
| `/hf-reset [mode]` | Reset soft, task-scoped, or full (full requires approval) |
| `/hf-bugfix <report>` | Regression-first bugfix workflow |
| `/hf-refactor <goal>` | Behaviour-preserving refactor workflow |

## Quality gates

Sixteen gates are evaluated during `/hf-verify`. A gate that cannot run reports **setup-required**, which is not the same as failing. A failing *required* gate leaves the project unverified and blocks shipping.

| Gate | Required | Threshold |
|---|---|---|
| `stackKnown` | yes | — |
| `specsAtomic` | yes | — |
| `openQuestionsResolved` | yes | — |
| `planApproved` | yes | — |
| `tasksAtomic` | yes | — |
| `testsExist` | yes | — |
| `unitTestsPass` | yes | — |
| `typecheckPasses` | yes | — |
| `lintPasses` | yes | — |
| `coverageMinimum` | no | 80 |
| `bddPasses` | no | — |
| `fuzzSmokePasses` | yes | — |
| `ablationSensitive` | yes | — |
| `securityReviewPasses` | yes | — |
| `specDrift` | yes | max 0 |
| `behaviorDriftForRefactor` | yes | max 0 |
| `browserE2ePasses` (browser, optional) | no | — |

## Safety model

- Read is allowed. **Edit asks. Bash asks.** Dependency install, file deletion, migration and commit all ask.
- **Deploy is denied in every phase.** `/hf-ship` produces artifacts and instructions; publishing, tagging and deploying are instructions behind an explicit approval.
- Every phase has its own scope: the bugfix phase refuses application-code edits until a regression test has been observed failing; the refactor phase refuses them until characterization tests exist and are judged sufficient; the verification phase is read-only.
- All ten approval kinds are recorded durably in `.hyperflow/state.json` and survive restarts.

**The honest boundary:** HyperFlow cannot stop the model from using the host's own edit and bash capabilities on application code. What it guarantees is that every phase transition and every gate artifact is kernel-gated — a bypass leaves the workflow visibly stuck and shipping blocked.

## Artifacts

Everything HyperFlow produces lives in `.hyperflow/`, in plain text, under version control:

```
.hyperflow/
├── state.json                  # phase, project, approvals, gates, metrics
├── prd/                        # source.md, index.json, extracted-summary.md
├── specs/SPEC-0001.md          # atomic specs
├── questions/Q-0001.md         # open questions
├── decisions/DEC-0001.md       # recorded decisions
├── plans/PLAN-0001.md          # plans, plus comparisons/ between versions
├── architecture/               # architecture notes
├── contracts/                  # interface contracts
├── tasks.json                  # the task graph
├── task-dag.mmd                # the graph, rendered
├── test-map.json               # the chosen test tooling
├── quality-gates.json          # gate configuration
├── quality-report.json         # the verification verdict
├── verification/               # per-gate evidence, review, security review
├── ci/                         # generated CI configuration
├── telemetry/                  # local event stream and summary
├── scheduler/                  # parallel run results
├── ablation/                   # ablation run results
├── release.md, rollback.md     # release artifacts
└── handoff.md                  # the session handoff
```

## Project structure

```
src/
├── index.ts                 # the plugin entry point
├── plugin/                  # the only layer that knows about OpenCode
├── core/                    # artifacts, schemas, workflow kernel, scheduler
├── tools/                   # the deterministic tool implementations
├── workflows/commands/      # the 21 command implementations
├── installer/               # install, uninstall, doctor
├── cli.ts                   # the package CLI
└── assets/                  # agents, command prompt bodies, skills
```

## Development

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run release:check       # full release qualification
```

The test suite runs headless — no host required. Host-dependent behaviour is tested behind an adapter seam.

## See also

| Page | Covers |
|---|---|
| [docs/architecture.md](docs/architecture.md) | How the system is put together and why: layers, execution model, data flow, directory layout, multi-repository workspaces |
| [docs/commands.md](docs/commands.md) | The 21 commands in detail |
| [docs/agents.md](docs/agents.md) | The 16 agents |
| [docs/skills.md](docs/skills.md) | The 34 skills and 3 extensions |
| [docs/tools.md](docs/tools.md) | The 43-entry tool registry |
| [docs/plugins.md](docs/plugins.md) | The OpenCode 2 plugin model |
| [docs/schemas.md](docs/schemas.md) | Every artifact and record format |
| [docs/safety.md](docs/safety.md) | Permissions, approvals, phase-scoped rules |
| [docs/migrations.md](docs/migrations.md) | State and installation migrations |
| [docs/troubleshooting.md](docs/troubleshooting.md) | Symptom → cause → fix |
| [examples/](examples/) | Three worked journeys |
| [openspec/changes/archive/2026-11-24-v1-parity-opencode-2/](openspec/changes/archive/2026-11-24-v1-parity-opencode-2/) | The v1.0 plan: proposal, design, 17 specs, 80 tasks |

## Current shipped state

The package ships the v1.0 feature set as version `1.0.0-rc`. The stable `1.0.0` release follows the release-branch matrix.

| Area | Shipped today |
|---|---|
| Host | OpenCode 2 plugin (`@opencode/plugin` 2.x), identity `hyperflow`, installed as a directory entry |
| Tools | One registry of 43 entries (the PRD's 36 plus seven declared additions) under the `hyperflow` namespace, with declared arguments and stable results |
| Commands | 21 registered programmatically, each with preconditions checked in code; never copied into the project |
| Agents | 16 installed as files under `.opencode/agents/` |
| Skills | 37 (the PRD's 34 plus 3 declared extensions), registered from packaged content; never copied |
| Workflow kernel | The only writer of the phase; all 21 phases reachable |
| Quality gates | All 16, with thresholds and setup-required distinct from failure |
| Safety | Ten approval kinds, phase-scoped rules, deploy denied outright |
| Doctor | Reports measured counts |
| Installed structure | The installer writes the 16 agent files, the model assignments under `agents` in `opencode.json`, the `.hyperflow/agent-models.json` ownership record, the full `.hyperflow/` artifact tree, and the plugin directory `.opencode/plugins/hyperflow/` holding the manifest `package.json` and the entry point `index.js` the host loads; it creates no `.opencode/commands/`, `.opencode/skills/`, or `.opencode/tools/` |
| BUGFIX and REFACTOR | Permission-table rows, not state phases; the active change is tracked in `state.activeChange` |
| Documentation | Counts and claims match the shipped surface, enforced by `npm run docs:check` |

## Version

The v1.0 parity change (`v1-parity-opencode-2`) is implemented on OpenCode 2: the host, command, agent, skill, tool, workflow, gate and safety surfaces above are the shipped behaviour. Package version is **1.0.0-rc**; release history is in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE).
