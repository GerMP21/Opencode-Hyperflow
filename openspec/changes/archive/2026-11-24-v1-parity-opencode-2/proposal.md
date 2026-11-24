# Proposal

## Why

OpenCode HyperFlow's PRD promises a complete, gated PRD→release workflow, but the shipped system implements roughly half of it and none of it runs on OpenCode 2: the user runs OpenCode v2.3.0, where V1 plugin implementations are not loaded at all. The repository also carries a second, never-shipped tree of stub assets (`src/templates/`) whose scaffold markers are asserted by a passing test, so the suite reports green while measuring unimplemented files. This change ports the plugin to OpenCode 2, makes the workflow kernel the only authority over phase transitions and quality gates, completes the PRD's command/tool/skill surface, and implements the v1.0 feature set — so that the artifact set a developer gets is exactly what the PRD specifies.

## What Changes

- **BREAKING** — Port the plugin from `@opencode-ai/plugin` (V1 SDK) to `@opencode/plugin` 2.x. V1 plugins do not load in OpenCode 2, and the plugin entrypoint currently exports no plugin factory at all (`src/index.ts:1-4`), so the registered package exposes zero hooks.
- **BREAKING** — Replace 37 per-file tool wrappers with one registry table. 20 of those wrappers call the real functions with wrong argument shapes or read result fields that do not exist (e.g. `src/assets/opencode/tools/hf_run_lint.ts:13` passes a string to an options-object API); the assets tree is copied, not compiled, so none of it was ever type-checked.
- **BREAKING** — Register all 21 `/hf-*` commands programmatically with kernel preflight, so preconditions are checked in TypeScript before the model runs, instead of asking the model to call tools in the right order.
- **BREAKING** — Split `hf_implement_task` into deterministic task-lifecycle tools. Its current driver requires JavaScript callbacks an OpenCode tool can never supply (`src/tools/implementation.ts:14-15`), so `/hf-implement` cannot run.
- Delete `src/templates/` (never shipped, entirely stubbed) and make `src/assets/` the single source of truth. The inventory test that currently requires `status: scaffolded` is deleted and replaced by one that fails when assets are stubs.
- Make `WorkflowKernel` the only writer of `state.phase`. Today only a test uses it; commands mutate phase directly, and `verify.ts:14` fabricates a `kernel` result without calling it. Six of the 21 PRD phases — including `SHIP_READY` and `HANDOFF_READY` — are unreachable.
- Complete the PRD surface: 5 missing agents, 21 missing skills, 7 missing command modules (`implement`, `next`, `loop`, `ship`, `handoff`, `bugfix`, `refactor`), 3 missing tools (`hf_update_task`, `hf_doctor`, `hf_detect_project_conventions`), and the 5 quality gates that never reach `hf_verify_project` (`fuzzSmokePasses`, `ablationSensitive`, `securityReviewPasses`, `specDrift`, `behaviorDriftForRefactor`).
- Implement the v1.0 feature set: parallel task execution, browser E2E, multi-repo support, release automation, telemetry reporting, plan comparison, and AST-aware ablation.
- Make `doctor` truthful. It currently fabricates counts with `Math.max(counts.agents, 16)` (`src/installer/doctor.ts:190-194`), and a test asserts the fabricated value.
- Rewrite the documentation and release history to match the shipped system, and retract `MVP_V01_COMPLETION.md`, which claims 14 LLM-runtime files that do not exist.

## Capabilities

### New Capabilities

No project specs exist yet (`openspec list --specs` is empty), so every capability below is new.

| Capability | Owns |
|---|---|
| `plugin-host` | Integration with the OpenCode 2 host: entrypoint, tool/command/skill registries, session context injection, permission and shell guards |
| `tool-contracts` | The public `hf_*` tool surface: one registry, correct argument schemas, stable result shapes, no divergent wrappers |
| `asset-surface` | The installed prompt assets — 16 agents, 21 command prompt bodies, 34 skills — as the single source of truth, validated by tests |
| `workflow-phases` | The 21-phase state machine: legal transitions, the kernel as sole writer of `state.phase`, approval records |
| `command-surface` | The 21 `/hf-*` commands: kernel-preflighted, deterministic, wired to tools and artifacts |
| `quality-gates` | The 16 quality gates: thresholds, evidence artifacts, aggregate status, blocking semantics |
| `safety-approvals` | Phase-scoped permissions and the 10 approval kinds; destructive operations gated, deploy denied |
| `installer-cli` | Installation, doctor, and CLI: truthful asset counts, safe config merge, agents-only install, `init`/`status`/`export` |
| `change-workflows` | Bugfix (regression-first) and refactor (characterization-first) workflows |
| `advanced-quality` | Property/fuzz smoke, AST-aware ablation, spec drift, behavior drift, quality scoring |
| `parallel-execution` | Dependency- and conflict-aware parallel task execution with isolated worktrees |
| `release-automation` | `/hf-ship`: gate-checked release artifacts, rollback and migration checklists, never deploys |
| `workflow-telemetry` | Local-only workflow metrics: event capture, aggregation, static report |
| `plan-comparison` | Re-planning comparison: deterministic plan diff, supersede chain, migration notes |
| `multi-repo` | Multi-repository and monorepo task graphs with per-repo artifacts and gates |
| `browser-e2e` | Browser end-to-end automation as an optional, gated evidence source |
| `docs-truth` | Documentation and release history that match the shipped system |

### Modified Capabilities

None — the project has no existing specs.

## Capability Map

Dependency direction (arrows point from dependency to dependent); no cycles.

```
plugin-host ──┬─→ safety-approvals
tool-contracts ─→ quality-gates ─┬─→ change-workflows
asset-surface ─┬─→ command-surface│  advanced-quality
                │        ↑         │  release-automation
workflow-phases ┴─→ quality-gates │  parallel-execution
                         │         │  plan-comparison
                         │         └─→ multi-repo
                         └─→ workflow-telemetry
plugin-host ─────────────→ browser-e2e
asset-surface ─→ installer-cli
```

**Build order (waves, single engineer, serial):**

| Wave | Content | Est. |
|---|---|---|
| 0 | OpenCode 2 skeleton, tool registry, delete `src/templates/`, retract false docs | 5–7d |
| 1 | Kernel authority, 21 commands, task-lifecycle tools, permission/shell guards | 8–10d |
| 2 | Installer shrink, truthful doctor, CLI surface, packaging | 3–4d |
| 3 | Gate parity (all 16 gates), bugfix/refactor workflows, fuzz/drift/score tools | 5–7d |
| 4 | v1.0 features in order: plan-comparison → telemetry → release → browser-E2E → multi-repo → AST ablation → parallel execution | 24–36d |
| 5 | Documentation rewrite, migration notes, cross-stack end-to-end, 1.0.0 | 3–5d |

Total: **48–69 engineer-days** (~10–14 weeks). The 20 PRD v1.0 acceptance criteria are the release floor and are all reachable within waves 0–3.

## Decisions

Adopted defaults; each closes an open PRD question (§26) or a discovered contradiction.

| # | Decision | Rationale |
|---|---|---|
| D1 | OpenCode 2 only; drop `@opencode-ai/plugin` | V1 plugins do not load in v2; dual support doubles the test matrix for one maintainer |
| D2 | Delete `src/templates/`; `src/assets/` is the single source of truth. The 34 PRD skills are retained, plus three the documentation declares as project extensions (`prd-atomization`, `tdd-workflow`, `workflow-gates`) | It is never shipped, entirely stubbed, and its test enforces the stubs |
| D3 | Browser automation = Playwright MCP registration + optional `e2e` gate | The PRD gives one line and no requirements; the model drives the browser, HyperFlow gates the evidence |
| D4 | Multi-repo = one task graph with a `repo` field + workspace manifest | Answers §26.8 with the smallest model that supports cross-repo tasks |
| D5 | Ship generates artifacts and instructions; it never deploys | Matches non-goals and acceptance criterion 19 |
| D6 | AST ablation uses the TypeScript compiler API (already a devDependency), TS/JS only, patch fallback | Resolves §26.5 with zero new dependencies |
| D7 | Telemetry is local-only: JSONL events + static HTML report; no server, no TUI | Resolves §26.6 and answers §26.3 "no" for v1.0 |
| D8 | Keep `TASK-####` identifiers; amend the PRD's `HF-001` sample | Migrating every artifact id for a doc sample is not worth it |
| D9 | `quality-gates.json` stays an array; add `threshold`/`maximum` fields | Additive change to the code's shape rather than a migration to the PRD's map |
| D10 | `.hyperflow/` files remain the state source of truth; `ctx.storage` unused for state | Keeps artifacts committable and diffable; the headless test suite depends on it |
| D11 | Coverage % is parsed and recorded; the gate stays non-required, ship blocks only on required gates | PRD marks `coverageMinimum` `required: false` with threshold 80 |
| D12 | Plugin ships as `.opencode/plugins/hyperflow/` directory; config uses `plugins`, and legacy `plugin` is still read | OpenCode 2 requires directory paths for local plugins |
| D13 | All 21 phases become reachable rather than deleted | `SHIP_READY`/`HANDOFF_READY` follow from the new `/hf-ship` and `/hf-handoff` |
| D14 | Non-markdown PRD ingestion stays out of scope | PRD marks it optional for v1.0 |
| D15 | Low-risk questions may be deferred, with a risk classification rule | Implements §26.11 rather than leaving `deferred` a dead enum |
| D16 | Conflicting decisions are detected and superseded via a chain | Implements §26.12; required by `plan-comparison` |

**Scope is fixed; the schedule flexes.** Descoping is not permitted: if a wave overruns, the estimate moves rather than the scope. All 17 capabilities stand as committed, and the wave-4 ordering is a delivery preference rather than a descope ladder.

## Impact

- **Code**: `src/index.ts`, a new `src/plugin/` layer (the only place OpenCode is referenced), `src/tools/`, `src/workflows/commands/`, `src/core/workflow/`, `src/core/schemas/`, `src/core/scheduler.ts`, `src/installer/`, `src/cli.ts`, `src/assets/`, and the deletion of `src/templates/` and `src/assets/opencode/tools/`.
- **Dependencies**: `@opencode-ai/plugin` → `@opencode/plugin` ^2.x. `zod` stays for internal artifact validation only. No new runtime dependencies.
- **Contracts**: the public tool surface changes shape (registry instead of files); `.hyperflow/quality-gates.json` gains threshold fields; `state.json` gains a workspace manifest reference; task artifacts gain a `repo` field.
- **User-facing**: `opencode.json` gains a `plugins` entry; `npx opencode-hyperflow install` installs agents only; the CLI gains `init`, `status`, `export`.
- **Tests**: `tests/templates/inventory.test.ts` is deleted; a new inventory test asserts real assets; new suites cover the plugin adapter, kernel-mediated commands, and each quality gate.
- **Docs**: `README.md`, `docs/*`, `ARCHITECTURE.md`, `MVP_V01_COMPLETION.md` are rewritten or retracted; `CHANGELOG.md` and `LICENSE` are created.
- **Systems**: the OpenCode 2 host. OpenCode 1.x users are no longer supported.
