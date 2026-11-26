> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the shipped behaviour: HyperFlow v1.0 on OpenCode 2, as implemented by the change `v1-parity-opencode-2`.
> The **Current shipped state** section at the end of this page states exactly what the package ships today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

# Command Reference

HyperFlow exposes exactly 21 slash commands. You type them in the OpenCode chat; they do not run in a terminal. Each command owns one step of the workflow, checks its own preconditions in code, and advances the workflow only through the workflow kernel.

If you have not installed HyperFlow yet, read the [README](../README.md) first.

## Contents

- [What a command is](#what-a-command-is)
- [Command quick reference](#command-quick-reference)
- [Shared conventions](#shared-conventions)
- [Command-to-agent binding](#command-to-agent-binding)
- [Foundation commands](#foundation-commands) — init, status, reset
- [PRD and specification commands](#prd-and-specification-commands) — load-prd, spec, clarify
- [Planning commands](#planning-commands) — plan, replan
- [Task commands](#task-commands) — tasks, testmap
- [Implementation commands](#implementation-commands) — implement, next, loop
- [Quality commands](#quality-commands) — verify, fuzz, ablate, review
- [Release and continuity commands](#release-and-continuity-commands) — ship, handoff
- [Change-workflow commands](#change-workflow-commands) — bugfix, refactor
- [The loop and parallel execution](#the-loop-and-parallel-execution)
- [The ship boundary](#the-ship-boundary)
- [Current shipped state](#current-shipped-state)
- [See also](#see-also)

## What a command is

A command is a registered, typed unit of workflow automation, not a markdown file that asks the model to behave. The plugin registers all 21 commands programmatically when it loads (design decision D-C); no command file is installed into your project. Your project receives agent definitions under `.opencode/agents/`, and nothing else — command prompt bodies and skills ship inside the package (design decision D-D).

Every invocation runs the same six steps, in this order:

1. **Preflight.** Before any model turn, TypeScript checks whether the phase is legal for this command, whether the approvals it requires are recorded, whether the quality gates it depends on are in the required state, and whether its input artifacts are readable.
2. **Refuse, if preflight fails.** The command returns the current phase, the blocking reasons, and the next legal action. It changes nothing: no artifact, no state file, no phase, no application code.
3. **Switch agent.** Only if preflight passes, the command switches to its owning agent and sends the packaged prompt body for that command.
4. **Run tools.** The agent calls the deterministic `hf_*` tools that do the actual work. The tools validate their arguments, refuse work they cannot perform, and report the evidence they produced.
5. **Write artifacts.** The tools write the command's documented artifacts under `.hyperflow/`, atomically and with backups.
6. **Advance the phase.** The command asks the workflow kernel for a transition. The kernel applies it, records it in `.hyperflow/audit.log` together with the requesting command, and nothing else writes the phase value.

Two invariants follow from this model:

- **Preconditions are checked in code, not asked for in prose.** A prompt cannot refuse. The command refuses first, and the model only runs when the preconditions hold.
- **The surface stays at 21 commands.** PRD acceptance criterion 20 requires the command surface to remain simple. New capability extends an existing command — `/hf-loop` gains serial and parallel modes, `/hf-testmap` gains the browser end-to-end slot, and the CLI status reports the telemetry summary — rather than adding a 22nd command.

A command never claims success it cannot evidence. If a required artifact was not written, the command reports a failure naming the artifact.

## Explicit command tokens

Gate-changing and destructive inputs are explicit. `--approve` records a plan or re-plan approval (and a deep fuzz run); `--confirm` overrides a dirty tree for `/hf-ship`; the first positional token selects a mode (`/hf-reset full`, `/hf-fuzz deep`, `/hf-implement complete`). A matching word elsewhere in the prompt does not change the command's effect, so `/hf-plan design the approve-button flow` writes a draft and records no approval.

A command that returns a failure says whether it refused at preflight or ran and failed; it never claims that nothing was run after its module executed.

A decision follows the same rule for the plan: an accepted decision recorded after approval clears the plan approval, not the specification approval, because the plan was approved against the earlier decisions.

Approval follows content. If a project specification is added or changed after the spec and plan approvals were recorded, both approvals are cleared and `/hf-implement` reports them as missing until the specs are re-approved and the plan is re-approved or re-planned. A specification write is refused outside the PRD-ingestion and spec phases. A bugfix or refactor spec does not invalidate the project approvals.

## Command quick reference

| Command | Owning agent | Entry phase | Exit phase | Key artifacts |
|---|---|---|---|---|
| `/hf-init` | hyper-conductor | `EMPTY`, `INITIALIZED`, `STACK_UNKNOWN`, `STACK_SELECTED` | `INITIALIZED`, then `STACK_UNKNOWN` or `STACK_SELECTED` | `.hyperflow/state.json`, `.hyperflow/quality-gates.json`, `.hyperflow/handoff.md` |
| `/hf-status` | hyper-conductor | any, including `BLOCKED` | unchanged | nothing (read-only); the CLI `status --metrics` reports the telemetry summary |
| `/hf-reset` | hyper-conductor | any | previous phase, or `EMPTY` for full | removes transient logs, the current task, or the whole workflow tree |
| `/hf-load-prd` | prd-ingestor | `INITIALIZED`, `STACK_UNKNOWN`, `STACK_SELECTED`, `PRD_CAPTURED`, `PRD_ATOMIZED`, `SPEC_DRAFTED`, `SPEC_BLOCKED`, `SPEC_CONFIRMED` | `PRD_CAPTURED` → `PRD_ATOMIZED` | `.hyperflow/prd/source.md`, `.hyperflow/prd/index.json`, `SPEC-*`, `Q-*`, `DEC-*` |
| `/hf-spec` | spec-architect | `INITIALIZED`, `STACK_UNKNOWN`, `STACK_SELECTED`, `PRD_CAPTURED`, `PRD_ATOMIZED` | `SPEC_DRAFTED`, or `SPEC_BLOCKED` | `SPEC-*`, `Q-*`, `DEC-*` |
| `/hf-clarify` | product-interviewer | `STACK_UNKNOWN`, `PRD_ATOMIZED`, `SPEC_DRAFTED`, `SPEC_BLOCKED`, `SPEC_CONFIRMED` | `STACK_SELECTED` or `SPEC_CONFIRMED` | `DEC-*`, updated `Q-*`, updated `SPEC-*` |
| `/hf-plan` | planning-master | `SPEC_CONFIRMED` | `PLAN_DRAFTED` → `PLAN_CONFIRMED` | `PLAN-*`, `.hyperflow/architecture/ARCH-*`, `.hyperflow/contracts/*`, `.hyperflow/active-plan.md` |
| `/hf-replan` | planning-master | `PLAN_DRAFTED`, `PLAN_CONFIRMED`, `PLAN_REJECTED` | `PLAN_DRAFTED` → `PLAN_CONFIRMED` | `DEC-*`, `PLAN-*`, the plan comparison artifact, `.hyperflow/active-plan.md` |
| `/hf-tasks` | task-slicer | `PLAN_CONFIRMED` | `TASKS_READY` | `.hyperflow/tasks.json`, `.hyperflow/task-dag.mmd` |
| `/hf-testmap` | test-strategist | `TASKS_READY` | `TEST_STRATEGY_READY` | `.hyperflow/test-map.json`, `.hyperflow/quality-gates.json` |
| `/hf-implement` | build-engineer | `TEST_STRATEGY_READY`, `IMPLEMENTING`, `IMPLEMENTED` | `IMPLEMENTING`; `IMPLEMENTED` when the last task completes | task status in `.hyperflow/tasks.json`, test evidence under `.hyperflow/verification/` |
| `/hf-next` | hyper-conductor | `TASKS_READY`, `TEST_STRATEGY_READY`, `IMPLEMENTING`, `IMPLEMENTED` | as `/hf-implement` | as `/hf-implement`, for the selected task |
| `/hf-loop` | hyper-conductor | `TEST_STRATEGY_READY`, `IMPLEMENTING`, `IMPLEMENTED` | `IMPLEMENTING`; `IMPLEMENTED` when the graph is finished, or `BLOCKED` when the run cannot proceed | per-task evidence, `.hyperflow/handoff.md`, scheduler results for serial and parallel runs |
| `/hf-verify` | hyper-conductor | `IMPLEMENTED`, `VERIFYING`, `VERIFIED` | `VERIFYING` → `VERIFIED` | `.hyperflow/quality-report.json`, `.hyperflow/verification/*` |
| `/hf-fuzz` | fuzz-smith | `IMPLEMENTING`, `IMPLEMENTED`, `VERIFYING`, `VERIFIED` | unchanged | `.hyperflow/verification/fuzz.log` |
| `/hf-ablate` | ablation-analyst | `IMPLEMENTING`, `IMPLEMENTED`, `VERIFYING`, `VERIFIED` | unchanged | sensitivity evidence under `.hyperflow/ablation/` |
| `/hf-review` | review-sentinel | `IMPLEMENTING`, `IMPLEMENTED`, `VERIFYING`, `VERIFIED`, `SHIP_READY` | unchanged | `.hyperflow/verification/review.md` |
| `/hf-ship` | release-guardian | `VERIFIED` | `SHIP_READY` | `.hyperflow/ci/<provider>.yml`, `.hyperflow/release.md`, `.hyperflow/rollback.md`, migration and observability checklists |
| `/hf-handoff` | context-steward | `IMPLEMENTED`, `VERIFIED`, `SHIP_READY`, `HANDOFF_READY` | `HANDOFF_READY` | `.hyperflow/handoff.md` |
| `/hf-bugfix` | hyper-conductor | `STACK_SELECTED`, `TASKS_READY`, `TEST_STRATEGY_READY`, `IMPLEMENTING`, `IMPLEMENTED`, `VERIFYING`, `VERIFIED`, `HANDOFF_READY`, `BLOCKED` | `IMPLEMENTING`; `IMPLEMENTED` when the fix task completes | `SPEC-BUG-*`, `Q-*`, `.hyperflow/tasks.json` |
| `/hf-refactor` | hyper-conductor | `STACK_SELECTED`, `TASKS_READY`, `TEST_STRATEGY_READY`, `IMPLEMENTING`, `IMPLEMENTED`, `VERIFYING`, `VERIFIED`, `HANDOFF_READY`, `BLOCKED` | `IMPLEMENTING`; `IMPLEMENTED` when the change task completes | `SPEC-REFACTOR-*`, `.hyperflow/tasks.json`, `.hyperflow/verification/behavior-drift.md` |

Phase names are exactly the 21 phases of the workflow kernel; `/hf-status` always reports one of them.

## Shared conventions

### Blockers

A command that cannot proceed returns a blocker report instead of throwing:

```text
Phase: TEST_STRATEGY_READY
Blocked by:
  - no task graph: .hyperflow/tasks.json is absent
Next legal action: /hf-tasks
```

Rules:

- A refusal never raises an unhandled error, aborts the session, or changes state.
- The same invocation repeated against unchanged state reports the same blocker set. Refusals are idempotent.
- A command whose precondition phase has not been reached reports the current phase, the blocking reasons, and the next legal action.
- A blocker is durable: it survives the session and appears in `/hf-status` and in `.hyperflow/handoff.md` until it is resolved.

### Approval requests

Some work cannot proceed without a human decision. HyperFlow requests exactly these ten approval kinds and records each grant with its kind, the resources it covers, and the time it was granted:

| Approval kind | Asked for by | Covers |
|---|---|---|
| Accept atomic specs | `/hf-spec`, `/hf-clarify` | The named `SPEC-*` artifacts |
| Accept architecture plan | `/hf-plan` | The named `PLAN-*` version |
| Activate re-planned plan | `/hf-replan` | The new `PLAN-*` version and its comparison |
| Install dependency | `/hf-testmap`, `/hf-implement`, both change workflows | The named package and the command that installs it |
| Run migration | `/hf-implement`, both change workflows | The named migration |
| Modify security-critical code | `/hf-implement`, `/hf-bugfix`, `/hf-refactor` | The named paths |
| Delete files | any command that would remove user files | The listed paths |
| Commit changes | `/hf-implement`, `/hf-loop` | The listed paths |
| Deploy | nothing — recorded, never honoured | Nothing; a deploy grant has no deployment effect |
| Allow behaviour change during refactor | `/hf-refactor` | The named changed behaviour |

A grant is scoped to the resources it names. The same operation against a different path is refused. Grants survive restarts. A refusal caused by a missing grant names the operation, its category, and the approval that would unblock it, and is never reported as success.

**Requesting and resolving.** A worker requests an approval with `hf_request_approval` (kind plus the exact resources) and stops. The user resolves it with `npx opencode-hyperflow approvals approve <id>` or `reject <id>`, optionally with `--reason`. The model has no resolution tool: `hf_resolve_approval` is not registered, and the tool guard refuses any attempt to grant an approval through `hf_write_state` or a resolution-shaped call.

**Command execution.** A command-bearing HyperFlow tool runs a command the project configured, never an arbitrary string. `hf_run_tests` takes a test `kind` (`unit`, `integration`, `bdd`, `property`, `fuzz`, `coverage`, `lint`, `typecheck`, `browser`) and reads the command from `.hyperflow/test-map.json`; the other `hf_run_*` tools do the same for their gate. Deploy denial is decided from the parsed operation, so a composed or tool-routed deploy is refused and recorded as `deploy.refused`.

### Phase legality

The kernel owns a legal transition table. Commands never assign a phase; they request a transition, and the kernel either performs it or refuses it. At minimum these transitions are refused:

```text
SPEC_DRAFTED  → IMPLEMENTING
PLAN_DRAFTED  → SHIP_READY
PLAN_REJECTED → TASKS_READY
IMPLEMENTING  → SHIP_READY
BLOCKED       → SHIP_READY
STACK_UNKNOWN → PLAN_DRAFTED
```

A refusal leaves the phase unchanged and is recorded in the audit log with the attempted target. A command whose work finished but whose target phase is illegal reports the refusal rather than claiming success. Every phase is reachable: a full run from an empty project through handoff enters all 21.

A project whose state cannot be migrated is placed in `BLOCKED` with a diagnostic naming the file and the reason, and the original file is preserved. `/hf-status` still works in `BLOCKED`.

### Artifact locations

All workflow state is committed under `.hyperflow/` in the project:

```text
.hyperflow/
├── state.json              # phase, current task, active plan, approvals, counters
├── quality-gates.json      # 17 gates (16 plus the optional browser), required flags, thresholds
├── quality-report.json     # last verification run
├── tasks.json              # the task graph
├── task-dag.mmd            # the same graph as Mermaid
├── test-map.json           # test kinds, commands, browser e2e slot
├── active-plan.md          # rendered copy of the active plan
├── handoff.md              # continuation summary
├── audit.log               # append-only decision and transition trail
├── prd/                    # source.md, index.json
├── specs/                  # SPEC-*.md
├── questions/              # Q-*.md
├── decisions/              # DEC-*.md
├── plans/                  # PLAN-*.md, one file per version
├── architecture/           # ARCH-*.md
├── contracts/              # API and data contracts
├── verification/           # coverage.json, security-review.md, fuzz.log, review.md, behaviour-drift.md
├── ablation/               # sensitivity runs
├── ci/                     # generated CI configuration, one file per detected provider
├── scheduler/              # parallel-run results
└── telemetry/              # append-only events and aggregated summary
```

Identifiers are stable and parseable: `SPEC-0001` (and `SPEC-BUG-0001`, `SPEC-REFACTOR-0001`), `Q-0001`, `DEC-0001`, `PLAN-0001`, `TASK-0001`. A task names its plan, its specs, its decisions, its dependencies, its done condition, and the test kinds that prove it.

## Command-to-agent binding

Each command declares exactly one owning agent. The plugin switches the session to that agent after preflight and before the packaged body is sent.

| Agent | Commands |
|---|---|
| `hyper-conductor` | `/hf-init`, `/hf-status`, `/hf-reset`, `/hf-loop`, `/hf-next`, `/hf-verify`, `/hf-bugfix`, `/hf-refactor` |
| `prd-ingestor` | `/hf-load-prd` |
| `spec-architect` | `/hf-spec` |
| `product-interviewer` | `/hf-clarify` |
| `planning-master` | `/hf-plan`, `/hf-replan` |
| `task-slicer` | `/hf-tasks` |
| `test-strategist` | `/hf-testmap` |
| `build-engineer` | `/hf-implement` |
| `review-sentinel` | `/hf-review` |
| `fuzz-smith` | `/hf-fuzz` |
| `ablation-analyst` | `/hf-ablate` |
| `release-guardian` | `/hf-ship` |
| `context-steward` | `/hf-handoff` |

**A broken binding is an installation error, not a runtime surprise.** Every shipped command declares an owning agent; that agent must exist in the installed bundle. The inventory check fails when a command resolves to no agent, naming the command and the missing agent. A command with a dangling binding is never registered, so the host never shows a command that cannot route. If you see a command listed with no agent behind it, your install is broken — reinstall rather than working around it.

The same check rejects an agent definition that declares broader edit or shell access than the default posture (reads allowed, edits and shell commands requiring approval, deployment denied).

## Foundation commands

### `/hf-init`

**Purpose.** Initialize HyperFlow in a repository and put the project in a known phase.

**Preconditions.** The repository is writable. Preflight passes trivially in `EMPTY`; re-running in a later phase is allowed and is idempotent.

**What it does.** Creates `.hyperflow/` with the artifact tree; writes the state file; detects the language stack and the project's existing conventions if code is present; writes the 16 quality gates with their defaults; verifies the installed agent surface; runs the doctor checks against the installed bundle.

**Writes.** `.hyperflow/state.json`, `.hyperflow/quality-gates.json`, `.hyperflow/handoff.md`, and the artifact directories.

**Refuses.** It does not overwrite existing HyperFlow artifacts without approval, and it does not invent a stack: when no stack is identifiable it creates a stack question and leaves the project in `STACK_UNKNOWN` instead of guessing.

**How it fails.** Detection failure is not an error, it is a question. A doctor finding (plugin not registered, test command not configured) is reported as a warning with the install diagnostic that fixes it, and does not fail initialization.

### `/hf-status`

**Purpose.** Report the workflow as it actually is, at any time, in any phase.

**Preconditions.** None. Preflight is satisfied in every phase, including `BLOCKED` and a project whose state had to be recovered.

**What it does.** Reads `.hyperflow/state.json` and the artifacts and reports:

- the current phase and the current task;
- the active plan version;
- the completed tasks and the blocked tasks, listed separately from the task in progress;
- every unresolved question, by identifier, plus the decisions recorded most recently;
- the quality gate status from the last verification run;
- the blockers that stopped the last command;
- the next recommended command;
- the local-only telemetry summary is available from the CLI `opencode-hyperflow status --metrics`; the slash command does not compute it.

**Writes.** Nothing. `/hf-status` is read-only.

**Refuses.** It does not write, repair, or advance anything, even when it can see the fix.

**How it fails.** It does not fail. Status is derived from recorded state and artifacts, so a project with a corrupt or missing plan still produces a status that names what is missing.

### `/hf-reset`

**Purpose.** Discard workflow state at one of three scopes.

**Inputs.** `soft` (default), `task`, or `full`.

**Preconditions.** `full` requires an explicit approval for that reset. `soft` and `task` require no approval.

**What it does.** `soft` clears transient run logs — verification output and scheduler results — and leaves the audit trail and every approved artifact intact. `task` resets the current task's status and attempt record, leaving the graph, specs, plans, and decisions intact. `full` removes the workflow artifacts and returns the project to `EMPTY`.

**Writes.** The affected state and artifact files; the audit log records the reset scope and, for `full`, the approval that permitted it.

**Refuses.** `full` without an approval discards nothing and reports the approval requirement. `soft` and `task` never touch approved specifications, plans, or decisions.

**How it fails.** A reset that cannot complete leaves the previous state intact and reports which path it could not remove.

## PRD and specification commands

### `/hf-load-prd <path>`

**Purpose.** Turn a complete PRD into atomic specifications, questions, and decisions.

**Preconditions.** The path is readable and inside the project (or inside a registered repository in a multi-repository workspace). The phase is `INITIALIZED`, `STACK_UNKNOWN`, or `STACK_SELECTED`.

**What it does.** Copies the raw document to `.hyperflow/prd/source.md`; writes `.hyperflow/prd/index.json` mapping each source section to the artifacts it produced; extracts goals, users, requirements, acceptance criteria, non-goals, constraints, risks, assumptions, explicit decisions, and open questions; writes one artifact per unit; detects the stack; asks stack questions when detection fails; asks dependency-clarification questions grounded in the specs and the stack.

**Writes.** `.hyperflow/prd/source.md`, `.hyperflow/prd/index.json`, `SPEC-*.md`, `Q-*.md`, `DEC-*.md`, and the resulting phase.

**Refuses.** It refuses a path outside the project, a non-markdown source (out of scope for v1.0, reported as such), and a run that would overwrite confirmed specifications without approval.

**How it fails.** An unreadable or empty document is a blocker naming the path. A document whose sections yield no atomic requirement is reported as a blocker rather than producing a placeholder spec. Specs that cannot be made atomic become questions, not silent merges.

### `/hf-spec <intent>`

**Purpose.** Write atomic specifications from freeform product intent, without a PRD.

**Preconditions.** The phase is `INITIALIZED` or `PRD_ATOMIZED`.

**What it does.** Saves the raw intent under `.hyperflow/prd/`; normalizes it; generates clarification questions where information is missing; writes atomic specs with problem, users, goals, functional and non-functional requirements, non-goals, constraints, acceptance criteria, and edge cases; separates open questions from confirmed requirements.

**Writes.** `SPEC-*.md`, `Q-*.md`, `DEC-*.md` for decisions the request states explicitly, and the raw snippet.

**Refuses.** It does not modify application code, and it does not guess a missing requirement into a spec — the gap becomes a question.

**How it fails.** If a draft spec is missing required content (acceptance criteria, non-goals), the project enters `SPEC_BLOCKED` and the command names the incomplete spec and what it lacks. It does not present an incomplete spec as ready for planning.

### `/hf-clarify`

**Purpose.** Resolve open questions into recorded decisions.

**Preconditions.** At least one unresolved question exists, and the phase is `STACK_UNKNOWN`, `PRD_ATOMIZED`, `SPEC_DRAFTED`, or `SPEC_BLOCKED`.

**What it does.** Reads the unresolved questions in identifier order; asks the blocking ones; writes each answer as an atomic decision; marks the question resolved; updates the specs that reference the answer; records the risk classification of each question; re-checks whether the specification gate is now satisfied.

**Writes.** `DEC-*.md`, updated `Q-*.md`, updated `SPEC-*.md`, and the resulting phase.

**Refuses.** It refuses to defer a question that blocks the specification, the stack selection, or a required approval. Only a question classified low risk may be deferred, and a deferred question is recorded with its classification and stops counting as unresolved.

**How it fails.** An unanswered blocking question leaves the phase unchanged and reports the question identifier. It never marks a question resolved without an answer.

## Planning commands

### `/hf-plan`

**Purpose.** Produce a technical plan, its architecture, and its contracts from confirmed specifications.

**Preconditions.** The phase is `SPEC_CONFIRMED`; the specification gate passes; no blocking questions remain.

**What it does.** Reads the atomic specs and decisions; confirms the stack (asking stack questions if it is still unknown, which blocks the transition rather than producing a stack-blind plan); generates the architecture, the data model, the API contracts, and the risk register; writes a new plan version that maps each major spec to components; identifies the test-strategy implications; requests the plan approval; activates the plan only once the approval is recorded.

**Writes.** `.hyperflow/plans/PLAN-*.md`, `.hyperflow/architecture/ARCH-*.md`, `.hyperflow/contracts/*`, and `.hyperflow/active-plan.md` on activation. The phase moves to `PLAN_DRAFTED` when the version is written and to `PLAN_CONFIRMED` on approval.

**Refuses.** It does not plan against an unknown stack, does not set the active plan before approval, and does not write application code.

**How it fails.** A plan version that cannot map a spec to a component is reported as incomplete and the plan stays unapproved. If the active plan is not approved, `planApproved` fails and planning is reported as the blocker, not as done. The plan carries no dependency map unless the planner supplies one; `/hf-tasks` is where an undeclared multi-task plan is refused.

### `/hf-replan <feedback>`

**Purpose.** Produce a new plan version in response to feedback, with an explicit account of what changed.

**Preconditions.** An active plan exists and the phase is `PLAN_DRAFTED`, `PLAN_CONFIRMED`, or `PLAN_REJECTED`.

**What it does.** Records the feedback as a decision; computes a comparison against the version being replaced, derived from the recorded plan structures rather than from prose; writes the new version with a `supersedes` reference; writes the comparison in the same operation; detects conflicts with accepted decisions and links the superseding decision; asks for confirmation of activation.

**Writes.** `DEC-*.md` for the feedback, `.hyperflow/plans/PLAN-*.md` for the new version, the comparison artifact beside it, and `.hyperflow/active-plan.md` after confirmation.

**Refuses.** It never activates a new version without explicit confirmation, never modifies a previous version, and never produces a plan version without its comparison — if the comparison cannot be produced, the operation fails and the active plan is unchanged.

**What the comparison contains.** Changed assumptions; added, removed, and changed risks, each in its own section; the specification-coverage delta; the impact on the task graph stated in terms of the affected `TASK-*` identifiers; and the migration steps, stating which completed work remains valid and what must be redone or abandoned. A dimension with no change is reported as unchanged, not omitted.

**How it fails.** Feedback that cannot be tied to a recorded decision is a blocker naming what it could not record. A failed comparison, an invalid successor, or a failed activation restores the predecessor's approval, status, and phase, and leaves the new version as an inactive draft; the feedback decision and draft remain as history.

## Task commands

### `/hf-tasks`

**Purpose.** Turn the active plan into a dependency-aware, atomic task graph.

**Preconditions.** The phase is `PLAN_CONFIRMED` and the plan approval is recorded.

**What it does.** Reads the plan, its `task_dependencies` declaration, and the specs; creates one task per unit of work; maps spec ids to task ids and attaches those as both `dependencies` and `depends_on`; binds each task to its spec's registered repository or the primary; attaches the related spec and decision identifiers, the acceptance criteria, the done condition, the expected test kinds, and the expected files; derives parallelizability from dependencies and file overlap; validates the graph; writes it and a Mermaid rendering.

**Writes.** `.hyperflow/tasks.json` and `.hyperflow/task-dag.mmd`.

**Refuses.** It rejects a graph that depends on an unknown task or that contains a cycle, names the offending identifiers, and preserves the previous graph. It refuses a multi-task plan with no `task_dependencies` entry for every spec, names the missing spec ids, and writes nothing. It refuses a spec declaring an unregistered repository. It does not accept a task without a done condition or without test expectations; a spec that maps to no task must be recorded as an explicit non-implementation note.

**How it fails.** Empty dependency data is a failure, not a default: a plan that declares nothing cannot produce a multi-task graph, and the refusal names the specs that need an entry. No spec order is invented. A re-plan inherits the predecessor's entries for specs that remain related and leaves a newly added spec undeclared until the planner supplies it.

### `/hf-testmap`

**Purpose.** Decide, per language and framework, how the project will be proven.

**Preconditions.** The phase is `TASKS_READY`.

**What it does.** Detects the language and framework; reads existing test dependencies and conventions; prefers what the project already uses; selects and configures the unit, integration, BDD, property/fuzz, coverage, lint, and typecheck tooling; records the browser end-to-end slot (framework, command, missing dependencies) without installing anything; generates the executable commands; writes the gate configuration including each gate's required flag and threshold or maximum.

**Writes.** `.hyperflow/test-map.json` and `.hyperflow/quality-gates.json`, plus `Q-*.md` where a dependency choice is unresolved.

**Refuses.** It does not install a missing dependency, does not overwrite the project's existing test configuration, and does not mark an unrunnable command as ready.

**How it fails.** A test command that cannot be executed is written with an explicit "requires setup" marker and a setup-required gate rather than a passing one. Missing dependencies are listed with the approval that would permit installing them.

## Implementation commands

### `/hf-implement [task-id]`

**Purpose.** Implement one task, red first.

**Preconditions.** The phase is `TEST_STRATEGY_READY`, `IMPLEMENTING`, or `IMPLEMENTED`; the task exists, its dependencies are complete, the plan is approved, the stack is known, and any declared dependency installation has its approval.

**What it does.** Runs the task lifecycle through three deterministic tools:

1. **Begin the task.** Resolves the task, loads its specs and decisions, runs the targeted test, and **refuses if that test already passes** — there is no failing behaviour to implement, so there is nothing to prove.
2. **Record an attempt.** After the agent's edit, runs the targeted test, parses the failure, records the attempt, and enforces the repair bound of three attempts per task.
3. **Complete the task.** Requires evidence that a test failed before the passing run, runs the task's related suite, writes the evidence, and marks the task complete.

The agent performs the edits between tool calls. The tools own the state transitions, the evidence, and the bound.

**Writes.** The task status and attempt count in `.hyperflow/tasks.json`; test-run evidence under `.hyperflow/verification/`; the updated `.hyperflow/handoff.md`; the transition to `IMPLEMENTING`, and to `IMPLEMENTED` when the last task completes.

**Refuses.** It refuses to implement when the targeted test already passes; refuses completion without a recorded failing attempt; refuses a fourth repair attempt, marking the task `blocked` with a compressed failure summary; refuses code edits before the red phase is recorded; and refuses a dependency install or migration without its approval.

**How it fails.** Three failed repairs mark the task blocked and stop work on it until it is unblocked. A test command that crashes is recorded as a failed attempt with its log, not as a pass.

### `/hf-next`

**Purpose.** Select and implement the next unblocked task.

**Preconditions.** A task graph exists and at least one task is eligible.

**What it does.** Selects the next task by dependency order first, then priority, risk, and testability, and reports why it chose that task; then runs the same lifecycle as `/hf-implement`.

**Writes.** As `/hf-implement`, for the selected task.

**Refuses.** It never selects a task whose dependencies are incomplete, and never reports a selection it did not make.

**How it fails.** When no task is eligible, it reports the blockers of the remaining tasks — which dependency, which approval — instead of idling or picking a blocked task.

### `/hf-loop`

**Purpose.** Advance the workflow across tasks without user input, up to a boundary.

**Preconditions.** The phase is `TEST_STRATEGY_READY`, `IMPLEMENTING`, or `IMPLEMENTED`; at least one task is eligible. A scheduled mode (`--serial` or `--parallel`) needs the host's session API, because each task is implemented by a child session.

**What it does.** Determines the next legal action, executes it, updates the handoff after each major step, and repeats. It stops at a checkpoint, a blocker, the repair limit, or the dispatch cap, **even when more tasks are ready**.

- **No flag.** Starts one task and stops with `MODEL_STEP_REQUIRED`; this is the default one-task starter, not an autonomous run.
- **`--serial`.** Runs ready tasks one at a time, in dependency order, until the graph is done or a boundary stops the run.
- **`--serial N`.** The same, but stops after N dispatches. N is a positive integer; 0, a negative number, and a non-integer are rejected before dispatch. A failed dispatch counts toward the cap.
- **`--parallel N`.** Runs up to N non-colliding tasks concurrently (1–16), each in an isolated copy, and merges results in a recorded order; see [The loop and parallel execution](#the-loop-and-parallel-execution).
- **`--serial` with `--parallel`.** Rejected with `MODE_CONFLICT` before any worker starts; the refusal names both flags and nothing is dispatched.
- **`--auto` or another retired flag.** Rejected with `MODE_UNKNOWN`, which names `--serial` as the replacement.

Every scheduled worker is verified before the run advances: the task counts as complete only when the graph records it completed and its last recorded attempt is green. A worker that returns without that state is reported as `EXECUTOR_INCOMPLETE` and stops new dispatch; the tasks already in flight finish and merge.

**Writes.** The per-task artifacts of each step, `.hyperflow/handoff.md` after each major step, and scheduler results for serial and parallel runs.

**Refuses.** It never performs a transition that requires an approval without the approval, never installs a dependency or runs a migration unprompted, and never continues past a repair limit or a failed verification.

**How it fails.** It stops and reports the boundary that stopped it — checkpoint, blocker, repair limit, or dispatch cap — plus the mode, the number of tasks dispatched, the tasks it left ready or pending, and the next legal action. It does not silently stop, and it does not skip the failing task to keep going. It does **not** run `/hf-verify` or `/hf-review`; the next action is the user's.

## Quality commands

### `/hf-verify`

**Purpose.** Evaluate the quality gates and produce an actionable report.

**Preconditions.** The phase is `IMPLEMENTED`, `VERIFYING`, or `VERIFIED`.

**What it does.** Evaluates the 16 gates, plus the optional browser end-to-end gate when the test map configures one:

`stackKnown`, `specsAtomic`, `openQuestionsResolved`, `planApproved`, `tasksAtomic`, `testsExist`, `unitTestsPass`, `typecheckPasses`, `lintPasses`, `coverageMinimum`, `bddPasses`, `fuzzSmokePasses`, `ablationSensitive`, `securityReviewPasses`, `specDrift`, `behaviorDriftForRefactor`.

Process gates are judged from authoritative records, not file presence: specification validity from the specs' required content, question resolution from the question records, plan approval from the recorded approval, task atomicity from the task records. Measured gates compare against their configured threshold or maximum; coverage is parsed from the coverage output and compared with its threshold, and the refactor drift gate applies its maximum to unapproved drift, so an approved behaviour change is reported as approved rather than as zero. Each gate records its elapsed time. Per-gate evidence is written to disk and referenced from the report.

**Writes.** `.hyperflow/quality-report.json` with the overall status, per-gate records, failures, warnings, recommendations, and generation time; per-gate evidence under `.hyperflow/verification/`; the run's gate statuses merged into `.hyperflow/quality-gates.json` (configured commands and entries verification did not evaluate are preserved); and, in a multi-repository project, the per-repository roll-up at `.hyperflow/verification/workspace-gates.json` in the primary repository.

**Refuses.** It does not mark a gate passing on file existence, and it does not treat setup-required as a pass. A gate that cannot run because its tooling is absent reports setup-required, names the missing prerequisite, and is listed separately from failures.

**How it fails.** A required gate that does not pass keeps the project out of `VERIFIED` and blocks ship readiness; the report names the failing gates and recommends the next action. Non-required failures appear as warnings and do not block. Unparseable coverage does not pass, records the reason, and preserves the raw output.

### `/hf-fuzz [mode]`

**Purpose.** Attack the input space and record what happened.

**Inputs.** `smoke` (default), `targeted`, or `deep`.

**Preconditions.** Tests exist and the phase is `IMPLEMENTING`, `IMPLEMENTED`, `VERIFIED`, or `VERIFYING`. `deep` additionally requires an explicit approval.

**What it does.** Selects the configured fuzz harness, feeds generated cases to the project's target rather than to a harness beside it, runs the bounded suite, records the seed so a failure is reproducible, and writes the log.

**Writes.** `.hyperflow/verification/fuzz.log`, and the fuzz gate's result in the next quality report.

**Refuses.** It does not run `deep` without approval, and does not install fuzz tooling: absent tooling is setup-required with the missing prerequisite named.

**How it fails.** A failure is reported with its seed and the failing case. A non-required fuzz gate that fails appears as a warning; a required one blocks verification.

### `/hf-ablate [target]`

**Purpose.** Prove that the tests are sensitive to the behaviour they claim to cover.

**Preconditions.** Tests exist and pass; the phase is `IMPLEMENTING`, `IMPLEMENTED`, `VERIFIED`, or `VERIFYING`.

**What it does.** Selects critical behaviour; applies a temporary mutation — AST-level for TypeScript and JavaScript, textual replacement as the fallback, with the mode recorded; runs the targeted tests; confirms they fail; restores the source; records the sensitivity result. If the tests still pass after the behaviour was removed, the behaviour is reported as weakly tested.

**Writes.** Sensitivity evidence under `.hyperflow/ablation/`, and the `ablationSensitive` gate result in the next quality report.

**Refuses.** It does not leave a mutation in place: the source is restored even when the run fails partway. It does not report a sensitivity result it did not observe.

**How it fails.** A surviving mutant fails the `ablationSensitive` gate and names the mutated behaviour and the tests that did not notice. A run that cannot restore the file stops and reports the unrestored path as a blocker.

### `/hf-review`

**Purpose.** Independent review of what was built, grounded in evidence.

**Preconditions.** The phase is `IMPLEMENTING`, `IMPLEMENTED`, `VERIFYING`, `VERIFIED`, or `SHIP_READY`.

**What it does.** Reviews spec compliance, test quality, security, maintainability, architecture consistency, overengineering, missing edge cases, behaviour drift for refactors, and regression quality for bugfixes. **Every finding cites the artifact, file, test result, or log that supports it.** A suspected issue with no supporting evidence is at most recorded as an unverified observation, never as a finding.

**Writes.** `.hyperflow/verification/review.md`.

**Refuses.** It is read-only with respect to application code and every workflow artifact other than its own output. It does not advance the phase and does not block shipping by itself — gates block shipping.

**How it fails.** A review that cannot read a required artifact reports which artifact it could not read and marks the affected checks as not performed, rather than producing a finding without evidence.

## Release and continuity commands

### `/hf-ship`

**Purpose.** Prepare a release package from a verified project.

**Preconditions.** The phase is `VERIFIED`; every required quality gate passes; the working tree is clean, or the user explicitly confirms shipping from a dirty tree.

**What it does.** Confirms the gates; detects the CI provider; generates CI configuration from the detected stack and the project's own configured commands and gates; writes release notes describing the changes since the previous release; writes a rollback plan; writes a migration checklist and an observability checklist and links them from the release notes; lists publish, tag, and deploy as instructions behind explicit approvals.

**Writes.** `.hyperflow/ci/<provider>.yml` for each detected provider, `.hyperflow/release.md`, `.hyperflow/rollback.md`, the migration checklist, and the observability checklist; the phase moves to `SHIP_READY` through the kernel; the audit log records the artifacts and whether the dirty-tree confirmation was used.

**Refuses.** It refuses while any required gate is failing and names the blocking gates. It refuses a dirty tree without confirmation, listing the modified paths. It refuses a phase from which `SHIP_READY` is not legally reachable. It never fabricates a provider: a project with no GitLab usage gets no GitLab pipeline.

**How it fails.** A failure before any artifact is written leaves the project not ship-ready and writes nothing. A non-required gate below its threshold is reported as a warning and does not block. Generation that cannot derive a command from the detected stack fails instead of emitting a fixed script body.

### `/hf-handoff`

**Purpose.** Produce a continuation summary that a fresh session can act on.

**Preconditions.** The project has recorded state; the phase is `IMPLEMENTED`, `VERIFIED`, `SHIP_READY`, or `HANDOFF_READY`.

**What it does.** Writes the phase, the active plan, the effective decisions, the completed tasks, the pending tasks, the changed files, the test commands, the known failures, and the next action.

**Writes.** `.hyperflow/handoff.md`; the phase moves to `HANDOFF_READY` through the kernel.

**Refuses.** It does not summarise state it could not read, and does not claim a passing test it has no evidence for.

**How it fails.** Missing sections are stated as missing with the artifact that would supply them, rather than omitted silently.

## Change-workflow commands

### `/hf-bugfix <bug-report>`

**Purpose.** Fix a defect with a regression test that fails first.

**Preconditions.** The project is initialized and has a task graph; the phase is `STACK_SELECTED`, `TASKS_READY`, `TEST_STRATEGY_READY`, `IMPLEMENTING`, `IMPLEMENTED`, `VERIFYING`, `VERIFIED`, `HANDOFF_READY`, or `BLOCKED`.

**What it does.** Converts the report into expected behaviour; writes an atomic bug specification with a stable identifier; writes reproduction questions when the report is ambiguous; creates the regression test expectation; identifies the likely affected files; adds a fix task that links to the bug specification; then runs the implementation lifecycle — with one extra rule: **edits to application code are refused until the regression test has been observed failing.**

**Writes.** `.hyperflow/specs/SPEC-BUG-*.md`, `Q-*.md`, `.hyperflow/tasks.json` with the linked fix task, test evidence under `.hyperflow/verification/`, and the phase transition.

**Refuses.** It refuses an app-code edit before a regression test exists, and refuses a regression test that omits the bug-spec identifier — the link must be checkable from spec to test and back. It refuses a test that passes against unmodified code: that means the reported behaviour was not reproduced.

**How it fails.** A non-reproducing test is a blocker that says the bug was not reproduced, and leaves code untouched. Three failed repairs block the task with a compressed failure summary. Abandoning the run records the outcome as blocked and does not count as a completed bugfix.

### `/hf-refactor <goal>`

**Purpose.** Change structure without changing behaviour, and prove it.

**Preconditions.** The project is initialized and has a task graph; the phase is `STACK_SELECTED`, `TASKS_READY`, `TEST_STRATEGY_READY`, `IMPLEMENTING`, `IMPLEMENTED`, `VERIFYING`, `VERIFIED`, `HANDOFF_READY`, or `BLOCKED`; the target's existing tests pass.

**What it does.** Writes an atomic refactor specification; marks behaviour change as forbidden unless approved; assesses the target's existing tests for sufficiency; generates characterization tests when they are insufficient; creates the refactor task graph; applies the change through the implementation lifecycle; runs behaviour-drift detection and records the comparison.

**Writes.** `.hyperflow/specs/SPEC-REFACTOR-*.md`, `.hyperflow/tasks.json`, `.hyperflow/verification/behavior-drift.md`, and the phase transition.

**Refuses.** It refuses an app-code edit until characterization tests exist and are judged sufficient, and refuses a behaviour change without the behaviour-change approval naming that behaviour. It refuses to complete a run whose drift no approval covers.

**How it fails.** Insufficient tests are a blocker that asks for characterization tests or a recorded confirmation that the existing tests are sufficient. A drift run reports the changed behaviours and the evidence that revealed them; zero drift is reported as zero, naming the tests and checks that established it. An approved drift is reported as approved, not as zero.

## The loop and parallel execution

`/hf-loop` is the only command that advances more than one task per invocation. Without a mode flag it remains a one-task starter. `--serial` and `--parallel` are the two autonomous modes; they are mutually exclusive and share the same verification and stop-reporting contract. A run that combined them is refused with `MODE_CONFLICT` before anything starts, and the refusal names both flags.

**Serial mode.** `/hf-loop --serial` runs ready tasks one at a time, in dependency order, through one child session per task, until no ready task remains or a boundary stops the run. Only one worker is active at a time, and the working tree is the project itself — no copy and no merge.

**The serial cap.** `/hf-loop --serial N` stops after N tasks have been dispatched, even when more are ready, and reports the tasks it left. N is a positive integer; 0, a negative number, and a non-integer are refused before any worker starts. The cap counts dispatches, not successes, so a failed attempt consumes budget. Without N there is no cap.

**Parallel mode.** `/hf-loop --parallel N` schedules tasks concurrently, where `N` is between 1 and 16 and defaults to 1. With `N` of 1 (or no flag) the loop is sequential, as before. With a larger value it runs tasks through the scheduler under five rules:

- **Dependency-aware scheduling.** A task starts only when every task in its declared dependency set is complete and successful. A pending, running, or blocked prerequisite holds the dependent task, whatever file group it belongs to.
- **Conflict-aware grouping.** Two tasks whose expected file sets overlap never run concurrently, even when their dependencies allow both to start. The run reports the pairing that forced serialization. A task's stored `parallelizable` flag cannot override either rule; scheduling is derived at run time from dependencies and file overlap.
- **Isolated copies.** Each concurrent task runs in its own working copy, created from the same recorded base revision, so one task's edits cannot appear in another's copy before merge-back.
- **Deterministic merge-back.** Results merge in a recorded order that does not depend on wall-clock completion. A merge conflict leaves the affected task blocked, preserves its result, and reports the conflicting paths; it is never discarded or silently resolved.
- **Bounded concurrency.** The number of concurrent tasks is configurable and bounded by a documented maximum. A value outside 1–16 is refused with `CONCURRENCY_INVALID`; the run never goes unbounded.

**Per-task verification.** Both autonomous modes verify every worker before advancing. A task counts as complete only when the task graph records it completed and its implementation evidence records a passing last attempt. A worker that returns without that state is reported as `EXECUTOR_INCOMPLETE`, is never recorded as complete, and stops new dispatch. Missing evidence is incomplete, never a pass.

**Failure stops new dispatch.** After a failed worker or a failed verification, no new task is dispatched. Tasks already in flight finish and merge, dependents of the failed task are recorded as blocked and name their prerequisite, and the run reports the failure and the tasks it never dispatched.

**Approvals are requested, never granted.** When a worker or the preflight needs an approval, the loop records a pending request with the kind and the resources it covers, reuses an equivalent pending request instead of creating a duplicate, reports the request identifier, and stops. It never resolves, grants, or infers an approval; only the user resolves the request.

**Minimal verification only.** The autonomous modes stop at the implementation boundary. They do **not** run `/hf-verify` or `/hf-review`; the result's next action points at `/hf-verify` for the user to run.

**Resumability.** A run interrupted with tasks in flight resumes from the scheduler results artifact in `.hyperflow/`. Tasks recorded complete are not re-executed; a task that started but recorded no outcome is re-run in a fresh isolated copy, and the discarded partial attempt is noted.

**Accounting.** Every task the run selected appears exactly once in the results artifact with its final state — completed, failed, or blocked — and its reason, and the project's metrics reflect those outcomes. The loop result also reports `mode`, `dispatched`, `completed`, `failed`, `remaining`, `stopReason`, and `nextAction`. No task disappears from the record.

**Plan-only fallback.** Parallel execution is the one v1.0 feature the plan treats as probe-first: if the run probe fails, `/hf-loop` keeps the dependency- and conflict-aware plan, executes serially, and reports the mode it used. The workflow is fully usable either way, because parallel execution is not among the PRD's acceptance criteria.

**Who drives a run.** A scheduled task is implemented by a child session bound to the task's working directory — the project tree for `--serial`, the isolated copy for `--parallel`: the plugin creates the session in that directory, sends it the task instruction, and waits for it to go idle. That driver is supplied by the host, so the command refuses with `EXECUTOR_REQUIRED` when no driver is available instead of scheduling work nobody will perform. A hand-written graph with no dependency data is serialised with a recorded warning, because an undeclared graph is not evidence of independence; a graph generated from a plan that declared independence is not.

```text
/hf-loop --serial            host session → verify → next task        (project tree)
/hf-loop --serial 2          one task, verify, one task, stop at cap
/hf-loop --parallel 4        up to 4 disjoint tasks in copies → verify → merge → next batch
/hf-loop --serial --parallel refuse before dispatch (MODE_CONFLICT)
```


## The ship boundary

`/hf-ship` produces artifacts and instructions. It never deploys.

What it produces:

- CI configuration under `.hyperflow/ci/`, one file per detected provider, derived from the detected stack and your configured commands and gates — not a fixed script body;
- release notes at `.hyperflow/release.md`, describing what changed since the previous release, or describing the initial release content when there is no previous release;
- a rollback plan at `.hyperflow/rollback.md`;
- a migration checklist and an observability checklist, linked from the release notes.

What it never does:

- it does not tag, commit, push, publish a package, create a release, or deploy;
- it emits no deploy, publish, or production-credential job that runs automatically;
- a recorded deploy approval has no deployment effect — deployment is denied in every phase, including release.

Publishing, tagging, and deployment appear only as checklist instructions, each naming the action and the approval it requires. Executing one is a separate, explicitly approved step whose approval and result are recorded in the audit trail.

## Current shipped state

The package ships the command surface described above. This table states how each area behaves today.

| Area | Shipped today |
|---|---|
| Command delivery | 21 commands registered programmatically with TypeScript preflight; prompt bodies packaged, not installed |
| Command coverage | All 21 registered, preflighted, and wired to tools |
| Preconditions | Checked in code before any model turn; refusal writes nothing |
| Phase advancement | Only the workflow kernel writes the phase; all 21 phases reachable |
| `/hf-implement` | Red-first, three lifecycle tools, three-attempt repair bound |
| `/hf-loop` | One-task starter by default; `--serial [N]` and `--parallel N` verify each worker before advancing |
| `/hf-ship` | Gate-checked artifact set; never deploys |
| `/hf-bugfix`, `/hf-refactor` | Regression-first and characterization-first, enforced by the permission layer |
| `/hf-review` | Findings derived from evidence, each one cited |
| `/hf-status` | Reports phase, blockers, questions, tasks, gates, and next action; the CLI `status --metrics` reports the telemetry summary |
| `/hf-plan` | Writes `.hyperflow/architecture/`, `.hyperflow/contracts/`, and activates only after approval |
| `/hf-tasks` | Dependency-aware graph with done conditions and expected test kinds |
| `/hf-replan` | Comparison artifact, feedback decision, supersede chain, confirmation before activation |
| `/hf-reset` | Soft clears transient logs only; full requires an explicit approval |
| Agent binding | Every command resolves to an installed agent, or the installation check fails |

## See also

- [Agents Reference](agents.md) — the 16 agents, what each owns, and how routing works
- [Tools Reference](tools.md) — the deterministic `hf_*` tools a command calls
- [Safety and approvals](safety.md) — the permission posture, the ten approval kinds, and the phase-scoped rules
- [State and artifacts](schemas.md) — the state file, the task graph, and the artifact schemas
- [Greenfield example](../examples/greenfield-workflow.md) — the full command sequence on a new project
