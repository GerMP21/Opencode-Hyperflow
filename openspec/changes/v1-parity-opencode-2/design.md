# Design

## Context

Current state facts that shape the approach (see `proposal.md` for motivation):

- The package exports **no plugin factory** (`src/index.ts:1-4`), so the registered package exposes zero hooks today. The 7 files in `src/assets/opencode/plugins/` use the OpenCode **V1** signature and V1 hook names (`hyperflow.ts:9`, `:23`), and V1 plugin implementations do not load in OpenCode 2 — which is the host the user runs (v2.3.0).
- The deterministic core is sound and headless-testable: `src/core/artifacts/ArtifactRepository.ts` (atomic writes, backups, PID locks, ID allocation, audit), `src/core/schemas/` (21 phases, transition table, migrations), `src/installer/` (conflict policy, partial recovery, doctor), `src/adapters/` (stack detection, conventions, test selection), `src/tools/` (23 modules). The 118 tests exercise these without a host.
- The **tool surface is duplicated and divergent**: 36 PRD tools, 37 shipped wrapper files, 20 of them calling real functions with wrong argument shapes or reading nonexistent result fields. The asset tree is copied rather than compiled, so none of it was ever type-checked.
- The **workflow kernel is unwired**: `src/core/workflow/index.ts:33-89` holds the real transition and precondition logic, but only one test calls it; commands write `state.phase` directly (`src/workflows/commands/tasks.ts:10`, `testmap.ts:10`, `spec.ts:23`, `load-prd.ts:22`, `clarify.ts:17`), and `verify.ts:14` fabricates a `kernel` object without calling it. Six of the 21 phases are unreachable.
- A second tree, `src/templates/`, holds the PRD-complete inventory (16/21/34/36) but is never shipped, entirely stubbed, and its stub markers are asserted by a passing test.
- 7 of 21 commands, 5 of 16 agents, 21 of 34 skills, 3 of 36 tools, and 5 of 16 quality gates have no implementation.

Constraints carried into the design:

- Single maintainer, serial execution.
- `.hyperflow/` must stay committable and diffable — the PRD's core promise and the precondition for the headless test suite.
- No new runtime dependencies.
- The host API surface is young; several domains are documented as experimental.

## Goals / Non-Goals

**Goals (design-level)**

- Exactly one place in the codebase knows about the OpenCode host, so host churn has a bounded blast radius.
- The workflow phase, the quality gates, and the approval records are authoritative and cannot be edited around.
- Every shipped asset is real: no scaffold markers, no stubs, no duplicate trees.
- The headless test suite keeps running without a host; host-dependent behavior is tested behind an adapter seam.

**Non-Goals (design-level)**

- Supporting OpenCode 1.x.
- A hosted service, a background daemon, or a database.
- A general-purpose CI platform: HyperFlow generates configuration and instructions, it does not become a pipeline runner.
- Replacing the host's own agent, skill, or command primitives — HyperFlow registers into them, it does not reimplement them.

## Decisions

### D-A — One host seam: `src/plugin/` is the only layer that imports `@opencode/plugin`

Everything in `src/core`, `src/tools`, and `src/workflows` stays a pure function `(options) → result` that reads and writes under a resolved project root. The host adapter resolves the root, converts schemas, and formats results.

**Alternative considered:** let tool implementations import the host SDK directly (as the current V1 asset wrappers do, by importing `opencode-hyperflow/dist/...` by package name). Rejected — it makes the core untestable without a host, and it is exactly how the 20 broken wrappers happened.

**Consequence:** the ~30 existing tool modules and 14 command modules need no signature changes to work on OpenCode 2; only the adapter around them changes.

### D-B — One tool registry, not 37 files

All tools become entries in a single registry table (`{ name, description, args, handler }`), registered in one host call under a single namespace.

**Alternative considered:** one file per tool, converted to the V2 shape. Rejected — it preserves the duplicate-tree failure mode, keeps 37 files to keep in sync with 36 PRD tools, and cannot fix the argument/result divergence without an equal amount of work. The registry makes the divergence a build-time error instead of a runtime surprise.

**Consequence:** the PRD's "36 tools" becomes a data property of one table, checkable in one place. The registry holds 42 entries — the PRD's 36, plus six additions the documentation declares: three task-lifecycle tools replacing the callback-bound implementation tool, the aggregate verification path, the security audit, and the BDD writer. The 20 broken wrappers disappear rather than get patched.

### D-C — Commands are registered programmatically, with kernel preflight

Each command registers with the host as a typed command whose `execute` performs preflight — phase legality, approvals, gate state — before any model turn happens. Only if preflight passes does the command switch to its agent and send the packaged prompt body.

**Alternative considered:** keep commands as installed markdown files (today's model). Rejected — the PRD's acceptance criterion 19 (no unapproved destructive operations) and criterion 12 (a quality report that reflects reality) both require preconditions to be checked in code, not asked for in prose. A prompt cannot refuse.

**Trade-off, stated honestly:** the model can still use the host's own edit and bash tools on application code. The design does not attempt to prevent that — it makes every phase transition and every gate artifact kernel-gated, so a bypass leaves the workflow visibly stuck and shipping blocked. This boundary is a deliberate limitation, not an oversight.

### D-D — Agents stay installed files; commands and skills do not

The host's agent API can list, get, update, and remove agents but cannot add one, so agents must be installed into the project. Commands and skills can be registered from packaged content.

**Consequence:** the installer's remaining job is agents-only. This is why the installer shrinks rather than disappears, and why `assets-surface` still has an installed-file surface while `command-surface` and skills do not.

### D-E — The kernel is the only writer of `state.phase`

Every phase-mutating path calls the kernel; commands and tools never assign a phase directly. A repository check fails the build if `phase` is written outside the core.

**Alternative considered:** keep direct writes and validate afterwards. Rejected — the audit log and the approval records are the evidence the PRD's gates depend on, and post-hoc validation cannot produce them.

**Consequence:** the 14 existing command modules are refactored mechanically, and the 7 new ones are written kernel-first.

### D-F — `.hyperflow/` files remain the state store; `ctx.storage` is not used for workflow state

The host's plugin storage is opaque, uncommittable, and invisible to the headless tests.

**Alternative considered:** move state to `ctx.storage` for convenience. Rejected — it would break the PRD's version-controllability promise and the entire test suite's premise. `ctx.storage` is used for at most two preferences (telemetry consent, last doctor run).

### D-G — `src/assets/` is the single tree; `src/templates/` is deleted

The stub tree is deleted in the same commit as the test that asserts its stubs, and the PRD-complete inventory it holds is harvested as a checklist of names only.

**Alternative considered:** keep both trees and make the templates real. Rejected — they are not shipped, so "making them real" would mean maintaining two copies of 34 skills and 36 tools.

**Consequence:** the inventory test inverts: it asserts the real surface exists and fails if any shipped asset contains a scaffold marker.

### D-H — `hf_implement_task` becomes three lifecycle tools

The current tool requires JavaScript callbacks that a host tool call can never supply. It is replaced by: begin a task (runs the target test, refuses if it already passes), record an attempt (runs tests, parses failures, enforces the repair cap), complete a task (green plus related suite, writes evidence). The model performs the edits between calls.

**Alternative considered:** keep one tool and have it shell out to the host's own edit capability. Rejected — that couples the tool to host internals and re-creates the callback problem in a worse place.

### D-I — Tool arguments are declared once in zod and converted for the host

zod v4 provides `z.toJSONSchema()`, so each registry entry declares its arguments in zod (matching the existing internal validation style) and the adapter converts. No new dependency; the host never sees zod.

**Trade-off:** the host's schema validation and our internal validation are two views of one declaration, which is the point — the divergence class disappears because there is one declaration.

### D-J — AST-aware ablation uses the TypeScript compiler API

`typescript` is already a development dependency, so AST-level mutation of TypeScript/JavaScript needs no new package. The string-replacement path stays as a fallback and the mode used is recorded in the result.

**Alternative considered:** adding a dedicated mutation engine. Rejected — it is a dependency, a licence question, and a large surface, for a capability the PRD asks to exist rather than to be industrial.

**Consequence:** AST ablation covers TypeScript and JavaScript only; other languages report the fallback mode honestly.

### D-K — Browser automation is a test-map slot, a runner, an optional gate, and a server registration

The PRD gives this feature one line and no requirements, so the design takes the minimum that is defensible and states it plainly: the test map gains a browser end-to-end slot; a runner executes the configured command and records evidence; the gate is optional and reports setup-required when nothing is configured; a browser automation server is registered when the host supports one, so the model can drive the browser while HyperFlow gates the evidence. No browser stack, no custom driver, no screenshot diffing, and browsers are never installed without approval.

**Alternative considered:** building an actual browser-driving capability. Rejected as product invention — it is a different product with a different dependency and licence profile, and the PRD never asks for it.

### D-L — Multi-repo is one task graph with a `repo` field plus a workspace manifest

Each task names the repository it belongs to; artifacts are written in the owning repository; the primary repository holds the aggregate report with per-repository gate sections; the stack is detected per registered repository.

**Alternative considered:** one `.hyperflow/` tree per repository with a federation layer. Rejected — it multiplies every artifact, gate, and approval rule by the number of repositories, and the PRD's own open question only asks how to *represent* cross-repo graphs.

### D-M — Telemetry is local-only: append-only events plus a static report

Events are appended to a JSONL file inside the project; a summary is aggregated from them; a dependency-free static HTML report is produced on request. Metrics that cannot be measured are reported as unavailable, never estimated.

**Alternative considered:** a live dashboard or a server. Rejected — the PRD's non-goals forbid a hosted service in v1 and forbid storing project state outside the repository.

### D-N — Ship never deploys

The release capability produces CI configuration, release notes, a rollback plan, a migration checklist, and an observability checklist, and surfaces publish/tag/deploy as instructions that run only after an explicit approval.

### D-O — Parallel execution is dependency-aware, isolated, and deterministic

Scheduling merges task dependencies with file overlap. Non-conflicting groups run in isolated working copies, driven by child sessions; results merge back sequentially; a merge conflict leaves the affected task blocked and reported. The existing scheduler already groups by file overlap but never consults dependencies, so it is corrected rather than replaced.

## Target architecture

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

Deleted: `src/templates/`, `src/assets/opencode/tools/`, `src/assets/opencode/plugins/`, `src/agents/` (duplicate of `src/workflows/commands/` behavior), `tests/templates/inventory.test.ts`.

## Data model changes

| Change | Detail |
|---|---|
| State schema v1 → v2 | Adds `workspace: { repos: [{ id, root, role, languages, frameworks }] }`; `project.root` retained for single-repo projects |
| `quality-gates.json` | Array entries gain optional `threshold` and `maximum` (coverage 80, drift 0) |
| `tasks.json` | Task gains `repo`; `dependencies` is populated rather than always empty; `parallelizable` is derived from dependencies and file overlap rather than asserted |
| Plan frontmatter | Gains `supersedes` / previous-plan reference; superseded plans are marked, never overwritten |
| Decision record | `supersedes` is populated; conflicting decisions are detected and linked |
| New artifact homes | `.hyperflow/architecture/`, `.hyperflow/contracts/`, `.hyperflow/ci/`, `.hyperflow/telemetry/`, `.hyperflow/scheduler/`, `.hyperflow/ablation/` — all registered in the installer's directory list and the shared bootstrap |
| New artifact files | `.hyperflow/release.md`, `.hyperflow/rollback.md`, `.hyperflow/telemetry/summary.json`, `.hyperflow/verification/coverage.json`, `.hyperflow/verification/security-review.md`, `.hyperflow/verification/fuzz.log` — replacing today's divergent names and paths |

All v1 → v2 changes are handled by the existing migration registry, which already scrubs legacy keys and recovers unreadable state into BLOCKED.

## Migration Plan

Ordered so that each step leaves the project working:

1. **Registry seam first.** Introduce `src/plugin/` and the tool registry while the V1 asset wrappers still exist; both sets are registered. Nothing user-visible changes.
2. **Host port.** Swap the dependency, export a real plugin factory, point the registry at the V2 host APIs. Verified in a scratch project on OpenCode 2.
3. **Asset consolidation.** Harvest the PRD name lists from `src/templates/`, write the missing agents and skills into `src/assets/`, delete `src/templates/` and its test, install the inverted inventory test.
4. **Kernel authority.** Refactor the 14 command modules onto the kernel; write the 7 missing ones; add the build check that forbids phase writes outside the core.
5. **Schema v2.** Add the migration, the new artifact directories, and the gate/task/plan field changes.
6. **Gate and safety work.** Fill the missing gates, enforce the phase-scoped permission rules, implement the approval kinds.
7. **v1.0 features**, in the wave-4 order: plan comparison → telemetry → release → browser E2E → multi-repo → AST ablation → parallel execution.
8. **Installer and CLI shrink**, then documentation and release history.

**Rollback:** every step is a normal commit on a branch; the migration is forward-only in schema but each step is independently revertible. The one-way door is the host port (step 2) — reverting it means reverting to a V1 plugin that no longer runs on the user's host. It is accepted deliberately: the host the user runs is v2.3.0.

## Risks / Trade-offs

- **Host API churn** → the seam (D-A) bounds it to `src/plugin/`; pin the exact minor version; treat experimental host domains as unavailable rather than depending on them.
- **Content writing is the hidden cost** — 5 agents and 18 skills of real prompt content plus 21 rewritten command bodies is prompt engineering, not TypeScript. Budget it as its own task per asset family; minimum-viable content first, refined against the example projects.
- **Kernel refactor touches every command** → mechanical, one command at a time, with that command's existing test as the safety net.
- **Parallel execution is the most failure-prone feature** → probe it before committing to it; the fallback (parallel-ready plans, human-driven execution) still satisfies the PRD's acceptance criteria because parallel execution is not among them.
- **Two features rest on requirements the PRD never wrote** (browser E2E, multi-repo) → their specs state the decision explicitly and their acceptance criteria are authored here, not derived; flagged in the proposal.
- **The tool registry is a single point of failure** → one table means one compile error can break every tool. Mitigation: the registry is built from a data table with per-entry type checking, and the contract test exercises every entry.
- **Deleting `src/templates/` removes the only PRD-complete inventory** → harvest the name lists into the specs and the inventory test before deleting; git history remains the undo button.

## Verification Strategy

The evidence path for this change, per capability:

| Claim | Evidence |
|---|---|
| The core is unchanged in behavior | The existing 118 headless tests stay green; no core test is rewritten to accommodate the port |
| The plugin loads and works on OpenCode 2 | A scratch project on OpenCode 2 loads the plugin, runs a command, and produces artifacts — captured as a recorded run, not a claim |
| The tool surface matches the PRD | The registry contract test enumerates all 36 PRD tools and exercises each against a fixture root; a signature mismatch fails the build |
| Gates are real | Each of the 16 gates is evaluated in a fixture that satisfies it and one that does not, asserting the pass/fail/setup-required status and the evidence path |
| Phases cannot be bypassed | A test attempts an illegal transition and an out-of-band phase write; both are refused |
| The assets are real | The inventory test fails on a scaffold marker; a fixture project install is asserted against the PRD counts |
| The features work | Each v1.0 capability has at least one end-to-end fixture scenario; parallel execution additionally has a scripted reliability probe |
| Docs match reality | A documentation check compares every documented asset count, command name, and tool field against the shipped surface |

## Open Questions

- Whether the host's browser automation server can be registered conditionally per project stack; if not, browser E2E degrades to the test-map slot and runner only. Deferrable — it does not change the specs or the task breakdown.
- Whether the host exposes a stable way to migrate projects between isolated working copies for parallel execution. Deferrable — the fallback path is specified.
