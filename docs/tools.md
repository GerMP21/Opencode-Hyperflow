# HyperFlow Tool Reference

> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the shipped tool surface: HyperFlow v1.0 on OpenCode 2, as implemented by the change `v1-parity-opencode-2`.
> The **Current shipped state** section at the end of this page states exactly what the package ships today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

HyperFlow's tools are where the workflow stops being advice. A command decides *what* should happen next, an agent reasons about *how*, and a tool is the code that actually reads the file, runs the command, writes the artifact, and returns a result the model cannot talk its way around.

This page is the reference for that surface: every tool, its arguments, its result, when it refuses, what it writes, and which quality gate its evidence feeds. If you are looking for which command calls which tool, read [Command Reference](commands.md) first.

---

## What a tool is

A tool is a deterministic function over a resolved project root: `(args, projectRoot) → result`. Given the same project state and the same arguments, it does the same thing and returns the same shape. It has no judgement to exercise and no gaps to fill in.

| Property | Contract |
|---|---|
| Deterministic | Same input, same project state, same outcome. No sampling, no model calls, no network. |
| Typed | Every argument is declared; an undeclared or missing argument is rejected before the handler runs. |
| Bounded | It reads and writes only under the resolved project root (or the repository that owns the task, in a multi-repository workspace). |
| Phase-neutral | It never sets the workflow phase. Only the kernel does. |
| Evidenced | If it writes an artifact or runs a command, it reports the path and status. If it produced no evidence, it says so. |
| Refusing | It returns a structured refusal rather than throwing, guessing, or reporting a suspicious success. |

### Tools, agents, and skills

| | Tool | Agent | Skill |
|---|---|---|---|
| What it is | A deterministic function | A configured persona for a model turn | Packaged prompt guidance for a technique |
| Who executes it | The host invokes it; code runs | The model reasons under the configuration | The model loads and applies it |
| What it decides | Nothing — it executes or refuses | Routing, selection, interpretation | How to perform a technique |
| What it writes | Artifacts, logs, task status, state fields other than `phase` | Application code, through tools | Nothing directly |
| How it fails | A structured refusal naming the unmet precondition and the next legal action | A blocker report to the user | Not applicable |
| Where it lives | One registry entry | An installed agent file | Packaged skill content |

The distinction matters in both directions. A tool that started "deciding" whether a spec is good enough would be an agent in disguise and would make the gate unreproducible. An agent that started writing `state.phase` directly would be a second kernel. The design keeps both from happening: tools execute and refuse; the kernel and the gates judge.

---

## The delivery model in v1.0

### One registry, one namespace

Every tool is an entry in a single table: `{ name, description, args, handler }`. The plugin registers that table in one host call, under one namespace. Adding a source file does not add a tool; adding an entry does, and an implementation file with no entry is never exposed.

There are no per-file tool wrappers. A tool exists because the registry says so, and the registry is the only place the host learns a tool's name.

### Arguments declared once

Each entry declares its arguments in zod. Registration converts that declaration to JSON Schema with `z.toJSONSchema()` and hands it to the host, so the host's validation and the tool's own validation are two views of one declaration rather than two things to keep in sync.

- A tool that declares a strict schema rejects an undeclared argument with a message naming it; an entry that uses a non-strict schema may ignore unknown keys. The tool's own section states which contract it follows.
- A missing required argument is rejected the same way.
- An entry whose declaration cannot be converted is a registration failure naming the entry, not a tool with unvalidated arguments.

### Result shapes are per tool

There is no single outer envelope. Most tools return an `ok` boolean plus their documented payload; some return an artifact, a score, or a run record. The exact fields are listed in each tool's section, and the plugin serializes the raw result. Do not assume a shared `tool`/`status`/`evidence` shape that a given tool does not document.

A structured refusal is a result with `ok: false` and a reason; a malformed or impossible call may throw, and the host surfaces the error. Nothing is written on a structured refusal path.

### Refusals where documented

Many tools return a structured refusal instead of throwing; the per-tool section says which. A structured refusal names:

1. The current phase (or "unknown" when no state exists).
2. The precondition that did not hold — the missing file, the unapproved plan, the unresolved question, the exhausted budget.
3. Why it did not hold, in one sentence.
4. The next legal action — usually the command or tool that would satisfy the precondition.

Nothing is written on the refusal path. A refused state write leaves `.hyperflow/state.json` byte-identical; a refused artifact write leaves any previous version in place.

### Tools never change the phase

`state.phase` belongs to the workflow kernel. No tool sets it.

- A state-writing call whose payload contains a `phase` is refused: the stored phase is unchanged and the refusal names the kernel as the required path.
- A tool that needs the workflow to advance returns the evidence and lets the command request the transition from the kernel.
- A repository check fails the build if `phase` is written outside the core, so this cannot quietly regress.

The consequence is worth stating plainly: a tool can complete its work while the project stays exactly where it was. That is not a bug. The phase moves when the command asks the kernel to move it, with the evidence in hand.

### Evidence

Every tool that produces an artifact, a command log, or a measurement reports it:

- the path (relative to the project root where practical),
- an identifier when the artifact has one (`SPEC-0004`, `RUN-0001`, `TASK-0012`),
- the status the evidence supports.

The verification report links those paths, so a gate result and the artifact behind it stay connected across sessions. A command never claims a phase it cannot evidence; neither does a tool.

### The contract test

An automated check invokes every registry entry against a fixture project root and compares the declared arguments and result fields with what the code actually does. A wrong argument type, a field that does not exist, or an entry with no exercised outcome fails the build and names the tool.

### Note on the count

The PRD names 36 tools, and that list is the contract set the registry is checked against. The registry also holds seven declared additions, so it carries **43 entries** in total:

| Declared addition | Why it exists |
|---|---|
| `hf_begin_task` | Marks a task in progress and runs its target test, refusing to start when the test already passes |
| `hf_record_attempt` | Runs the tests, parses the failures, and enforces the repair budget for one attempt |
| `hf_complete_task` | Confirms the task is green, writes its evidence, and closes the task |
| `hf_request_approval` | Records a pending approval for an operation and returns its id, without granting it |
| `hf_verify_project` | The aggregate verification path the `/hf-verify` command runs |
| `hf_security_audit` | The read-only security scan that produces the `securityReviewPasses` evidence |
| `hf_write_bdd` | Writes the behaviour feature file the `bddPasses` gate consumes |

The first three replace `hf_implement_task`, which was never one of the PRD's 36; this page documents them in their own section as well. Every entry above is declared here, and the inventory check fails if an entry appears in the registry without a declaration here.

---

## The registry at a glance

Thirty-six PRD entries, grouped by family, plus the seven declared additions above. "Gate" names the quality gate this tool's evidence feeds; `—` means no gate depends on it.

| Tool | Family | Purpose | Reads | Writes | Gate |
|---|---|---|---|---|---|
| `hf_detect_stack` | Detection | Identify languages, frameworks, package manager, test runners, build tools | Manifests, lockfiles, config files | — (evidence paths in the result) | `stackKnown` |
| `hf_prompt_for_stack` | Detection | Turn a failed detection into a stack question | State, detection result | `.hyperflow/questions/Q-*.md` | — (answers `stackKnown`) |
| `hf_detect_project_conventions` | Detection | Read the project's folder, naming, import, and test conventions | Directory tree, sample sources | — | — |
| `hf_read_state` | State | Read the workflow state | `.hyperflow/state.json` | — | — |
| `hf_write_state` | State | Write selected state fields, never the phase or approvals | `.hyperflow/state.json` | `state.json`, `audit.log`, backup | — |
| `hf_update_task` | State | Change one task's non-terminal status | `.hyperflow/tasks.json` | `tasks.json` | — |
| `hf_ingest_prd` | PRD | Read a PRD, index its sections, extract a summary | The PRD source | `prd/source.md`, `prd/index.json`, `prd/extracted-summary.md` | — |
| `hf_atomize_prd` | PRD | Break the PRD into atomic specs, questions, and decisions | Ingested PRD and sections | `specs/SPEC-*`, `questions/Q-*`, `decisions/DEC-*` | `specsAtomic` |
| `hf_write_atomic_spec` | Spec | Write one spec artifact | `specs/` | One `SPEC-*.md` | — |
| `hf_write_atomic_question` | Spec | Write one question artifact | `questions/` | One `Q-*.md` | — |
| `hf_write_atomic_decision` | Spec | Write one decision artifact | `decisions/` | One `DEC-*.md` | — |
| `hf_resolve_question` | Spec | Record a question's answer and link the decision | The question, specs, decisions | Updated `Q-*`, linked `DEC-*` | `openQuestionsResolved` |
| `hf_validate_specs` | Spec | Check specs, questions, and decisions for completeness | `specs/`, `questions/`, `decisions/` | — | `specsAtomic` |
| `hf_write_plan` | Planning | Write a plan version, architecture, contracts, and re-plan comparison | Specs, questions, decisions, active plan | `plans/PLAN-*`, `architecture/ARCH-*`, `contracts/*`, comparison | — |
| `hf_validate_plan` | Planning | Check a plan maps to specs and has no unresolved stack question | The plan, specs, questions | — | — (checks what `planApproved` requires) |
| `hf_activate_plan` | Planning | Make a confirmed plan the active one | The plan, approval record | `active-plan.md`, `state.json` | `planApproved` |
| `hf_write_tasks` | Task | Generate the dependency-aware task graph and DAG | Active plan | `tasks.json`, `task-dag.mmd` | `tasksAtomic` |
| `hf_next_task` | Task | Select the next eligible task and report why | `tasks.json`, spec links | — | — |
| `hf_select_tests` | Testing | Select test tooling, commands, and the browser slot; write the gates | Stack, conventions, manifests | `test-map.json`, `quality-gates.json` | `testsExist` |
| `hf_generate_test_command` | Testing | Emit the command that runs a task's tests | Test map, task | — | — (reads the `testsExist` map) |
| `hf_run_tests` | Testing | Run a configured test kind and record the run | Test map, kind | `verification/*.log` | `unitTestsPass` |
| `hf_run_lint` | Testing | Run the configured lint command | `test-map.json` | `verification/lint.log` | `lintPasses` |
| `hf_run_typecheck` | Testing | Run the configured typecheck command | `test-map.json` | `verification/typecheck.log` | `typecheckPasses` |
| `hf_run_coverage` | Testing | Run coverage, parse the percentage, compare it to the threshold | `test-map.json`, gate config | `verification/coverage.json` | `coverageMinimum` |
| `hf_parse_failures` | Testing | Compress a failure log into an actionable summary | A run result or log text | — | — |
| `hf_run_bdd` | Testing | Run the configured BDD suite | Test map | `verification/bdd.log` | `bddPasses` |
| `hf_run_fuzz` | Fuzz | Run a smoke, targeted, or deep fuzz pass | Fuzz harness, test map | `verification/fuzz.log`, run record | `fuzzSmokePasses` |
| `hf_run_ablation` | Ablation | Disable a behaviour, run the tests, restore the source | Target source, test map | Ablation record, patch backup | `ablationSensitive` |
| `hf_score_quality` | Quality | Score the project from recorded evidence | Quality report, tasks, fuzz, ablation, drift | `quality-score.json` | — |
| `hf_detect_spec_drift` | Quality | Find implementation, tests, or contracts not covered by a spec | Tasks, source, tests, contracts | `drift/spec-drift.json` | `specDrift` |
| `hf_detect_behavior_drift` | Quality | Find behaviour changes a refactor was not allowed to make | Baseline, changed files, tests | `drift/behavior-drift.json` | `behaviorDriftForRefactor` |
| `hf_generate_ci` | Release | Generate CI configuration from the stack and gates | Stack, gate config | `.hyperflow/ci/*` | — |
| `hf_generate_release_notes` | Release | Write release, rollback, migration, and observability artifacts | State, tasks, decisions | `release.md`, `rollback.md`, checklists | — |
| `hf_compact_context` | Context | Assemble the minimum context a task needs | State, tasks, specs, plan, diffs | — | — |
| `hf_handoff` | Context | Write the continuation summary | State, tasks, decisions, quality report | `.hyperflow/handoff.md` | — |
| `hf_doctor` | Release | Check the installation, configuration, and artifacts, with measured counts | Install tree, config, state, test map | — | — |

---

## Reading a tool entry

Every entry below uses the same five fields:

- **Purpose** — what it does, in one sentence.
- **Arguments** — the declared inputs. `?` marks an optional argument.
- **Result** — the payload fields beside the envelope.
- **Refuses** — the conditions that produce a refusal instead of work.
- **Evidence** — what the result points at, and where it lives.

Common to all of them: `targetDir` is the resolved project root, results carry the envelope described above, and nothing writes outside the root or the owning repository.

---

## Detection tools

Detection answers "what is this project" without asking, and asks only when the answer is not there.

### `hf_detect_stack`

**Purpose.** Detect the language, framework, package manager, test runners, build tools, and the CI and container tooling the project already uses.
**Arguments.** `targetDir`.
**Result.** `status` (`detected` or `unknown`), `languages`, `frameworks`, `packageManager`, `testRunners`, `buildTools`, `missingDependencies`, `evidence` (the manifest or config files that proved each finding), and `questions` (what could not be determined).
**Refuses.** Argument and path violations only. An undetected stack is a `status: "unknown"` result, not an error — the workflow asks a question instead of failing.
**Evidence.** The evidence list names the files the detection rested on. Nothing is written.

### `hf_prompt_for_stack`

**Purpose.** Ask for the stack when detection cannot establish one, as a recorded question rather than a chat prompt.
**Arguments.** `targetDir`.
**Result.** `id`, `path`, `title` of the written question.
**Refuses.** Argument and path violations only. It does not treat an unknown stack as a failure.
**Evidence.** One `Q-*.md` under `.hyperflow/questions/`, blocking the specs and plan that depend on the answer. The question covers language, backend, frontend, runtime, package manager, database, API style, deployment target, and testing preference.

### `hf_detect_project_conventions`

**Purpose.** Read how this project already does things, so generated tests and code follow it instead of a house style.
**Arguments.** `targetDir`.
**Result.** `folders`, `sourceFolders`, `testFolders`, `testFilePatterns`, `importStyles`, `namingConventions`, `packageLayout`.
**Refuses.** Argument and path violations only. A project with no recognisable convention returns empty lists rather than guessed ones.
**Evidence.** Nothing is written; the result is input to `hf_select_tests` and to the writing skills.

---

## State tools

State is the workflow's memory, kept in committable files under `.hyperflow/`.

### `hf_read_state`

**Purpose.** Read the current workflow state.
**Arguments.** `targetDir`.
**Result.** `state` — `version`, `phase`, `project`, `activePlanId`, `currentTaskId`, `approvals`, `gates`, `metrics` — or `null` when the project has no state yet.
**Refuses.** A state file that exists but cannot be parsed and could not be recovered is a refusal naming the path; it is never reported as an empty state, because "no state" and "corrupt state" lead to different next actions.
**Evidence.** The state path and its schema version.

### `hf_write_state`

**Purpose.** Write the state fields a workflow step legitimately owns.
**Arguments.** `targetDir`, plus any of `currentTaskId`, `activePlanId`, `stackStatus`. There is no `phase` argument, and no `approvals` argument.
**Result.** `ok`, `state` (the stored state), and `path`.
**Refuses.** A payload containing `phase` — refused, nothing written, the kernel named as the required path. Approval fields are rejected at the schema boundary and refused by the tool guard; use `hf_request_approval` and the human resolution path. A missing state file. A lock held by another live process.
**Evidence.** `.hyperflow/state.json`, the prior version kept as a backup, and an `audit.log` event.

### `hf_update_task`

**Purpose.** Change one task's non-terminal status without rewriting the graph.
**Arguments.** `targetDir`, `taskId`, `status` (one of `pending`, `in_progress`, `blocked`, `failed`), `reason?`.
**Result.** `task` (the updated task), `ok`, and `path`.
**Refuses.** An unknown task id. `passed`, `completed`, or `skipped` — completion goes through `hf_complete_task` with recorded evidence. An unknown status. A payload carrying a workflow phase, which is not this tool's business.
**Evidence.** `.hyperflow/tasks.json` after the atomic write, with the previous version backed up.

### `hf_request_approval`

**Purpose.** Record a pending approval for an operation that needs one, and return its identifier.
**Arguments.** `targetDir`, `kind` (one of the ten), `resources?` (the package, migration, paths, or behaviour the grant covers), `reason?`.
**Result.** `ok`, `approval` (`id`, `kind`, `status: pending`, `requestedAt`), `resources`, `acceptedKinds`, `message`.
**Refuses.** A kind outside the ten — nothing is written and the accepted kinds are listed. A missing state file.
**Does not.** Grant, resolve, or infer the approval. The request stays pending until the user runs `npx opencode-hyperflow approvals approve|reject <id>`.
**Evidence.** `.hyperflow/state.json`, the scoped resources in `.hyperflow/approval-scopes.json`, and an `approval.requested` audit event.

---

## PRD and specification tools

A PRD becomes a set of small, addressable artifacts — not a summary the model paraphrases later.

### `hf_ingest_prd`

**Purpose.** Read a PRD document, index its sections, and extract a summary that later steps can cite.
**Arguments.** `targetDir`, `prdPath`, `allowExternalPrd?`.
**Result.** `sourcePath`, `sourceRelativePath`, `sections` (id, title, level, line range), `summaryPath`, `indexPath`, `raw`.
**Refuses.** A path outside the project (or outside the registered repositories) when external ingestion is not allowed. A missing or unreadable file. A document with no identifiable sections.
**Evidence.** `.hyperflow/prd/source.md`, `.hyperflow/prd/index.json`, `.hyperflow/prd/extracted-summary.md`.

### `hf_atomize_prd`

**Purpose.** Break the ingested PRD into atomic specs, open questions, and decisions in one pass.
**Arguments.** `targetDir`, `sourcePath`, `sourceRelativePath`, `sections`, `raw` — accepts an ingest result unchanged.
**Result.** `specs`, `questions`, `decisions` (each `{ id, path, title, source }`), `index`, `validation`.
**Refuses.** Sections that were never ingested. A spec it cannot write with required content. It refuses rather than silently dropping a section, because a dropped requirement is invisible later.
**Evidence.** Each written `SPEC-*`, `Q-*`, and `DEC-*` path, plus the validation result over the set.

### `hf_write_atomic_spec`

**Purpose.** Write exactly one spec artifact with its frontmatter and body.
**Arguments.** `targetDir`, `title`, `type?`, `source?`, `acceptanceCriteria?`, `edgeCases?`, `relatedQuestions?`, `relatedDecisions?`, `repo?`, `body?`.
**Result.** `id`, `path`, `title`, `source`.
**Refuses.** A title that identifies an existing spec, when the call would overwrite it. A related question or decision that does not exist. A `repo` that is not registered in the workspace manifest. A spec body with no content beyond frontmatter.
**Evidence.** One `specs/SPEC-*.md` file, with the prior version backed up if the id already existed.

### `hf_write_atomic_question`

**Purpose.** Write exactly one question artifact.
**Arguments.** `targetDir`, `title`, `reason?`, `blocks?`, `body?`.
**Result.** `id`, `path`, `title`, `source`.
**Refuses.** A `blocks` entry naming an artifact that does not exist. An empty title.
**Evidence.** One `questions/Q-*.md` with `status: unresolved`.

### `hf_write_atomic_decision`

**Purpose.** Write exactly one decision artifact and its links.
**Arguments.** `targetDir`, `title`, `context?`, `decision?`, `consequences?`, `relatedSpecs?`, `resolvedQuestions?`, `body?`.
**Result.** `id`, `path`, `title`, `source`.
**Refuses.** A referenced spec or question that does not exist. A decision that contradicts an accepted one without naming it as superseded.
**Evidence.** One `decisions/DEC-*.md`; when it supersedes an earlier decision, both records name the link.

### `hf_resolve_question`

**Purpose.** Record an answer to a question, link the decision it produced, and update what the question blocked.
**Arguments.** `targetDir`, `questionId`, `answer`, `rationale?`.
**Result.** `ok`, `questionId`, `decisionId`, `affectedSpecs`.
**Refuses.** An empty answer — resolving without an answer is the failure mode this tool exists to prevent. An unknown question id. A question already resolved by a different decision.
**Evidence.** The updated `Q-*.md` (`status`, `answer`, `resolved_by`), the linked `DEC-*.md`, and the ids of the specs whose status changed.

### `hf_validate_specs`

**Purpose.** Check that the specification set is complete enough to plan against.
**Arguments.** `targetDir`.
**Result.** `ok`, `specCount`, `errors`, `warnings`.
**Refuses.** Argument and path violations only. An invalid set is a reported validation result with `ok: false` and named errors, not a refusal — the caller needs the list.
**Evidence.** Each error names the spec or question it concerns. Nothing is written.

Checks: every spec has a title, a type, a status, and acceptance criteria or a recorded reason it has none; open questions are separated from resolved ones; decisions are linked where they apply.

---

## Planning tools

### `hf_write_plan`

**Purpose.** Write a plan version — architecture, contracts, task dependencies, and, on a re-plan, the comparison against the version it replaces.
**Arguments.** `targetDir`, `title?`, `feedback?`, `relatedDecisionIds?`, `taskDependencies?`.
**Result.** `id`, `path`, `validation`, and `comparison` on a re-plan.
**Refuses.** A plan that does not map to the spec set. A `taskDependencies` map that omits a related spec, names an unknown spec, names itself, or contains a cycle — refused before the plan is written. A re-plan that cannot produce its comparison — the failure is reported, the active plan is unchanged, and the new version is not presented as usable. Feedback that contradicts an accepted decision without a supersede record.
**Evidence.** `plans/PLAN-*.md`, `architecture/ARCH-*.md`, `contracts/*`, and on a re-plan, the comparison artifact. The predecessor is recorded by id and left untouched.

### `hf_validate_plan`

**Purpose.** Check a plan against the specs and the recorded decisions.
**Arguments.** `targetDir`, `planId`.
**Result.** `ok`, `planId`, `coverage`, `errors`, `warnings`, `unmappedSpecs`.
**Refuses.** An unknown plan id. Otherwise it reports `ok: false` with named problems: a spec the plan does not cover, a missing risk or dependency list, an unresolved stack question, a test strategy that cannot be executed.
**Evidence.** The errors and the spec-coverage number. Nothing is written.

### `hf_activate_plan`

**Purpose.** Make a plan active when its approval is already recorded by the human-initiated command path. Activation never grants an approval.
**Arguments.** `targetDir`, `planId`.
**Result.** `ok`, `planId`, `previousPlanId`, `activePlanPath`, `validation`, and `reason` on a refusal.
**Refuses.** A plan that does not validate. A plan whose approval is not recorded — the plan keeps its status, the state flags are unchanged, and the refusal names the command path that records the approval. A `planId` that is not the version the user confirmed.
**Evidence.** `.hyperflow/active-plan.md`, the approval record in `state.json`, and the audit event naming the superseded plan.

---

## Task tools

### `hf_write_tasks`

**Purpose.** Generate the task graph from the active plan: one atomic task per unit of work, with dependencies, expected tests, expected files, and a repository binding.
**Arguments.** `targetDir`.
**Result.** `ok`, `path`, `dagPath`, `planId`, `tasks`, `validation`.
**Refuses.** A multi-task plan with no `task_dependencies` entry for every related spec — the missing spec ids are named and nothing is written. A task that depends on an unknown task, and a dependency cycle — the offending ids are named and the previous graph is preserved. A spec declaring an unregistered repository. A plan that is not active. A task with no done condition or no expected test type.
**Evidence.** `.hyperflow/tasks.json`, `.hyperflow/task-dag.mmd`, and the validation result.

Missing dependency data is a refusal, not an assumption: a graph whose tasks carry no dependencies cannot be scheduled safely, because "no dependency recorded" is not the same as "independent".

### `hf_next_task`

**Purpose.** Select the next eligible task and explain the selection.
**Arguments.** `targetDir`.
**Result.** `ok`, `task` (or `null`), `ready`, `blocked`, `reason`.
**Refuses.** No task graph. It reports an empty selection with the blockers of the remaining tasks rather than selecting a task whose dependencies are incomplete.
**Evidence.** The reason string names the dependency, priority, risk, and testability facts behind the choice. Nothing is written; the lifecycle tools own task state.

---

## The task lifecycle

Implementation is three tools, not one. The model performs the edits between calls; the tools own the red-phase record, the attempt count, and the evidence.

This trio replaces a single implementation tool. A host tool call cannot supply JavaScript callbacks, so one tool cannot both hold the repair loop and hand control back to the model for each edit; three tools can, and each one's contract is checkable on its own.

### `hf_begin_task`

**Purpose.** Start a task only when there is failing behaviour to implement.
**Arguments.** `targetDir`, `taskId?`.
**Result.** `task`, `context` (the compact context pack), `testCommand`, `red` (the failing run), `attempts` (0 of 3).
**Refuses.** The targeted test already passes — there is no failing behaviour to prove, so implementation must not start. The task's dependencies are incomplete. The plan is not approved. The stack is unknown. A declared dependency installation has no approval.
**Evidence.** The red run's log path, `currentTaskId` and `in_progress` status in `tasks.json`, and an audit event. No application code is written.

### `hf_record_attempt`

**Purpose.** Record one repair attempt and enforce the budget.
**Arguments.** `targetDir`, `taskId?`, `summary?`, `changedFiles?`.
**Result.** `attempt` (1–3), `remaining`, `result` (the test run), `failure` (compressed summary), `budgetExhausted`.
**Refuses.** An attempt recorded before `hf_begin_task` — there is no red phase to repair against. A fourth attempt: the task is marked `blocked` with the compressed failure summary, and further attempts are refused until it is unblocked.
**Evidence.** The run log under `.hyperflow/verification/`, the attempt counter, the `blocked` status when the budget runs out, and a `task.repair` telemetry event.

### `hf_complete_task`

**Purpose.** Mark a task done, with proof that it was red before it was green.
**Arguments.** `targetDir`, `taskId?`, `changedFiles?`, `summary?`.
**Result.** `task`, `green` (the passing run), `related` (the related suite), `evidencePath`.
**Refuses.** No recorded failing attempt for the current task — completion without red-phase evidence is exactly the claim this tool refuses to make. A related suite that fails. A green run whose command is not the targeted test, which would mean the evidence proves something else.
**Evidence.** The green and related run logs, the evidence record, `tasks.json` status, and the handoff update the command performs.

### Red-before-green, and the budget

| Rule | Behaviour |
|---|---|
| Begin refuses green | A target test that already passes means nothing is being implemented; the call is refused and no code changes. |
| Edits happen between calls | The model writes the test and the implementation; the tools run tests and record what happened. |
| Completion needs red | `hf_complete_task` refuses unless a failing attempt is recorded for this task. |
| Three attempts, then blocked | Attempts are bounded at three per task. A fourth is refused; the task is marked `blocked` with a compressed failure summary. |
| No phase writes | The tools record task state and evidence. The command asks the kernel for the phase transition. |

---

## Testing tools

### `hf_select_tests`

**Purpose.** Choose the tooling the project should use, preferring what is already there, and write the executable commands and gate configuration.
**Arguments.** `targetDir`.
**Result.** `ok`, `path`, `qualityGatesPath`, `testMap` (`language`, `framework`, `packageManager`, `unit`, `integration`, `bdd`, `property`, `fuzz`, `coverage`, `lint`, `typecheck`, `browser`, `commands`, `missingDependencies`), `recommendations`.
**Refuses.** An unknown stack — the stack must be detected or supplied first. A selected runner that cannot be invoked is written with an explicit "requires setup" marker instead of being reported as ready.
**Evidence.** `.hyperflow/test-map.json` and `.hyperflow/quality-gates.json`. Missing dependencies are listed, never installed.

### `hf_generate_test_command`

**Purpose.** Emit the command that runs this task's targeted tests.
**Arguments.** `targetDir`, `taskId?` or `task?`.
**Result.** `ok`, `command`, `reason`.
**Refuses.** No test map. No resolvable task. A test kind the project has not configured — `command` is `null` and `reason` names the missing prerequisite rather than emitting a command that would fail confusingly.
**Evidence.** The command string and the test-map entry it came from.

### `hf_run_tests`

**Purpose.** Run a test kind the project configured and record the run.
**Arguments.** `targetDir`, `kind` (one of `unit`, `integration`, `bdd`, `property`, `fuzz`, `coverage`, `lint`, `typecheck`, `browser`), `taskId?` (narrows a unit or integration run to the task's expected test files), `timeoutMs?`, `logName?`. There is no arbitrary `command` argument.
**Result.** `ok`, `kind`, `command` (the configured command that ran), `result` (`exitCode`, `stdout`, `stderr`, `durationMs`, `logPath`), `message`, `available`.
**Refuses.** A kind with no configured command — `result` is `null` and `message` names the available kinds. An arbitrary command is not part of the schema and cannot be submitted.
**Evidence.** The log file under `.hyperflow/verification/`, linked from the result. A run that cannot start reports `setup-required` with the reason.

### `hf_run_lint`

**Purpose.** Run the configured lint command and record the verdict.
**Arguments.** `targetDir`.
**Result.** `status` (`passed`, `failed`, `setup-required`), `gate`, `result`, `path`.
**Refuses.** No configured lint command — reported as `setup-required`, which is not a pass.
**Evidence.** `verification/lint.log` and the gate record carrying the elapsed time.

### `hf_run_typecheck`

**Purpose.** Run the configured typecheck command and record the verdict.
**Arguments.** `targetDir`.
**Result.** `status`, `gate`, `result`, `path`.
**Refuses.** No configured typecheck command — `setup-required`.
**Evidence.** `verification/typecheck.log` and the gate record.

### `hf_run_coverage`

**Purpose.** Run coverage, parse the percentage from the output, and judge it against the configured threshold.
**Arguments.** `targetDir`.
**Result.** `status`, `gate` (with `required`, `threshold`, and the measured percentage), `result`, `path`.
**Refuses.** No configured coverage command — `setup-required`. Coverage that completed but yielded no parseable percentage does not pass: the reason is recorded and the raw output is kept.
**Evidence.** `.hyperflow/verification/coverage.json` with the measured value and the threshold. The gate is non-required by default, so a below-threshold value blocks shipping only when the project marks it required.

### `hf_parse_failures`

**Purpose.** Compress a noisy failure log into the five facts a repair needs.
**Arguments.** `result` (a test-run result) or `text` (raw log), `command?`.
**Result.** `ok`, `summary`, `failures`, `command`, `files`, `assertions`, `likelyRootCause`, `suggestedNextAction`, `setupRequired`, `truncated`.
**Refuses.** Nothing beyond unreadable input. It does not invent a root cause: when the log does not support one, `likelyRootCause` is `null` and `truncated` says whether the input was truncated.
**Evidence.** None written; the summary is the evidence.

### Browser automation

A browser stack is optional. HyperFlow never bundles, downloads, or installs a browser driver, and it never rewrites the host's MCP configuration. When the host exposes an MCP surface and the project records a browser stack in `.hyperflow/test-map.json` or its package manifest, the plugin reports the browser server the host already configures and the session context names it. When no server is configured, nothing is registered and `doctor` reports `BROWSER_SERVER_ABSENT` with the manual step. A server the user disabled stays disabled.

The browser end-to-end suite itself is a test kind: `.hyperflow/test-map.json` records the detected framework, the command, and the repository that owns it. The gate is optional and never blocks release when no suite is configured.

### `hf_run_bdd`

**Purpose.** Run the configured BDD suite and record the scenario count and verdict.
**Arguments.** `targetDir`.
**Result.** `status` (`passed`, `failed`, `setup-required`, `skipped`), `command`, `scenarios`, `result`, `path`, `details`.
**Refuses.** No configured BDD suite — `setup-required`, listed separately from failures and never counted as a pass.
**Evidence.** `verification/bdd.log` and the `bddPasses` gate record.

---

## Fuzz tools

### `hf_run_fuzz`

**Purpose.** Feed generated inputs to the project's own fuzz target and record what happened.
**Arguments.** `targetDir`, `mode?` (`smoke`, `targeted`, `deep`), `seed?`, `runs?`, `timeoutMs?`, `approveDeep?`.
**Result.** `ok`, `status`, `path`, `run` (`mode`, `seed`, `runs`, `failures`, reproducibility evidence with the case file and log path).
**Refuses.** `deep` mode without the approval it requires. No fuzz target configured — `setup-required` with the missing prerequisite named.
**Evidence.** `.hyperflow/verification/fuzz.log`, the generated case file, and a run record whose seed reproduces the run. Defaults are 100 runs for smoke, 1,000 for targeted, 10,000 for deep, with a 60-second timeout.

---

## Ablation tools

### `hf_run_ablation`

**Purpose.** Disable a behaviour, run the targeted tests, and record whether they noticed.
**Arguments.** `targetDir`, `target`, `targetFile`, `find`, `replace`, `timeoutMs?`.
**Result.** `ok`, `status`, `path`, `run` (`mode`, `target`, `ablation`, `testsFailedAsExpected`, `meaningfulCoverage`, `restored`).
**Refuses.** A target file outside the project. An empty `find` string. A mutation that leaves the code uncompilable — reported as an invalid ablation rather than a surviving mutant.
**Evidence.** The ablation record under `.hyperflow/ablation/`, the patch backup, and proof the source was restored. The mutation mode (`ast` for TypeScript/JavaScript, `text` otherwise) is recorded, so a fallback is visible rather than implied.

---

## Quality tools

### `hf_score_quality`

**Purpose.** Produce a quality score from recorded evidence — the report, the task graph, fuzz and ablation records, and drift findings.
**Arguments.** `targetDir`.
**Result.** `ok`, `path`, `score` (`overall`, `specCompliance`, `testQuality`, `coverage`, `security`, `maintainability`, `fuzzResilience`, `ablationSensitivity`, `behaviorDrift`).
**Refuses.** Argument and path violations only. Missing inputs lower the score and are named in the category evidence; they do not produce a fabricated number.
**Evidence.** `.hyperflow/quality-score.json` with one evidence reference per category.

### `hf_detect_spec_drift`

**Purpose.** Find work that exists without a specification behind it, or a specification no work satisfies.
**Arguments.** `targetDir`.
**Result.** `ok`, `path`, `report` (the drifting items, each with its file or id and the reason).
**Refuses.** Argument and path violations only. A project with no specs reports drift for every implementation file rather than returning clean.
**Evidence.** `.hyperflow/drift/spec-drift.json`; the `specDrift` gate fails when the count exceeds its maximum of zero.

### `hf_detect_behavior_drift`

**Purpose.** Find behaviour that changed during a refactor, which is the one thing a refactor may not do.
**Arguments.** `targetDir`, `changedFiles?`.
**Result.** `ok`, `path`, `report`.
**Refuses.** A changed-file set outside the project. Otherwise it reports what it found, including "no baseline to compare against" as an explicit result rather than a pass.
**Evidence.** `.hyperflow/drift/behavior-drift.json`; the `behaviorDriftForRefactor` gate fails on any finding.

---

## Release and context tools

### `hf_generate_ci`

**Purpose.** Generate CI configuration from the detected stack and the project's configured gates.
**Arguments.** `targetDir`.
**Result.** `ok`, `path`, `manifestPath`, `generation` (provider, steps, and the gate each step enforces).
**Refuses.** An unknown stack — it does not guess a provider. A provider the implementation does not support.
**Evidence.** The generated configuration at the detected provider's location, plus the generation manifest under `.hyperflow/ci/` that records what was derived from what.

### `hf_generate_release_notes`

**Purpose.** Write the release artifact set: notes, rollback plan, migration checklist, and observability checklist.
**Arguments.** `targetDir`, `version?`.
**Result.** `ok`, `path`, `rollbackPath`, `observabilityPath`, `notes`.
**Refuses.** A version that does not match the package manifest. It does not decide ship readiness — the command reads the gate report and the kernel first.
**Evidence.** `.hyperflow/release.md`, `.hyperflow/rollback.md`, and the checklists, all at stable paths the ship command cites.

### `hf_compact_context`

**Purpose.** Assemble the smallest context pack that lets a task be worked: the task, its specs and decisions, the relevant plan sections, and the current failures.
**Arguments.** `targetDir`, `taskId?`, `phase?`.
**Result.** `ok`, `target`, `phase`, `includes`, `excludes`, `artifacts` (`{ path, content }`).
**Refuses.** A `taskId` that is not in the graph.
**Evidence.** The `includes` and `excludes` lists are the evidence: they say what was left out and why, which is what makes a context pack auditable rather than merely small.

### `hf_handoff`

**Purpose.** Write the continuation summary a later session can start from.
**Arguments.** `targetDir`, `status` (`completed`, `blocked`, `in_progress`), `summary`, `taskId?`, `evidencePath?`, `failureSummary?`, `changedFiles?`, `tests?`, `nextAction?`.
**Result.** `ok`, `path`, `summary`.
**Refuses.** A `status` outside the three permitted values. A `blocked` handoff with no failure summary — a blocker without its reason is not a handoff.
**Evidence.** `.hyperflow/handoff.md`, carrying the phase, the task, what changed, the evidence paths, and the next legal action.

### `hf_doctor`

**Purpose.** Check the installation, the configuration, the state, and the artifacts, and report measured counts — not floors, not guesses.
**Arguments.** `targetDir`.
**Result.** `checks` (`code`, `severity` (`pass`/`warn`/`fail`), `message`, `fix`), `assetCounts` (measured), `openCodeConfig`, `stackStatus`, `git`, `configuredCommands`, `missingDependencies`, `partialInstall`, `corruptState`.
**Refuses.** Argument and path violations only. A failing check is a finding with a fix, not a refusal: doctor's whole job is to report.
**Evidence.** Nothing is written. Each finding names the file or command it inspected, so the report can be checked.

Checks include: the host configuration exists and registers the plugin; agents are installed; `.hyperflow/` and its artifact directories exist; state and test map validate; the stack is detected or marked unknown; git is detected; a configured test or lint command actually runs.

---

## v1.0 operations on the surface

The v1.0 capabilities do not add user-facing commands, and they do not invent a second tool surface. They extend the entries above. Where the plan fixes a behaviour but does not name the registry entry that carries it, this page states the contract and says so rather than inventing a name.

### Browser end-to-end runner

The test map gains a browser end-to-end slot: framework, command, and missing dependencies, recorded by `hf_select_tests` and emitted by `hf_generate_test_command`. When the slot is configured, the run path executes the configured command and records the result, duration, and evidence exactly like any other test kind — in a multi-repository project, in the repository that owns the suite.

A missing browser framework is recorded as a missing dependency, never installed. An unconfigured slot reports `setup-required`.

### Browser gate

An optional gate record beside the 16 quality gates, of which 14 are required by default. Unconfigured, it reports `setup-required` and does not fail the project or block release. Configured and failing, it is a failure with its evidence — never downgraded to `setup-required`, skipped, or non-blocking.

Browser automation itself is offered only when the host exposes it and the project has a browser stack. HyperFlow bundles no driver and installs no browser: the model drives the browser, HyperFlow gates the evidence.

### Scheduler entry point

The parallel mode runs a dependency- and conflict-aware schedule over the task graph: a task starts only when every dependency is complete, and two tasks that touch the same file never run concurrently regardless of dependencies. Each concurrent task runs in its own isolated copy from a recorded base revision; results merge back in a deterministic order; a merge conflict leaves the affected task `blocked` and reported.

Every selected task appears exactly once in the run record under `.hyperflow/scheduler/`, which is also what makes an interrupted run resumable. Concurrency is bounded and configurable; an out-of-range value is refused or clamped with an explicit report.

The plan specifies this behaviour but does not name the registry entry that carries it. `/hf-loop` is the command that drives it.

### Plan comparison

Every re-plan produces a comparison against the plan it replaces, in the same operation that writes the new version — `hf_write_plan` returns it as `comparison`. A re-plan that cannot produce the comparison fails and leaves the active plan unchanged.

The comparison enumerates changed assumptions; added, removed, and changed risks in separate sections; the specification-coverage delta; the impact on the task graph by task id; and the migration steps, stating which completed work stays valid and what must be redone or abandoned. A dimension with no change is reported as unchanged, not omitted. It is computed from the recorded plan structures, so narrative-only differences produce no deltas.

`hf_activate_plan` requires a recorded plan approval and never writes one: until the approval exists, the previous plan stays active and the new version is retained but inactive. A decision that contradicts an accepted one is superseded through an explicit link rather than left effective alongside it.

### Telemetry report

Events are appended during ordinary operation to `.hyperflow/telemetry/events.jsonl`. A summary is aggregated to `.hyperflow/telemetry/summary.json`, covering the PRD's four questions — speed, quality, token efficiency, and adoption. A static, dependency-free report is produced from that summary and opens with no network and no external asset.

A metric the events cannot determine is listed as unavailable and is not estimated. An observation that cannot be attributed to a phase, task, or command is excluded and counted with its reason. A store written under an unsupported format version is reported as incompatible, and no summary is produced from it. `/hf-status` presents the same summary in text.

No data leaves the project: no network request, no upload, no hosted service. The plan specifies this behaviour but does not name the registry entry that produces the report; the release-and-context family is where it belongs.

### Update-task operation

`hf_update_task` changes a single task's non-terminal status against the graph, refuses an unknown id, and cannot write a workflow phase or a terminal status. Task completion is owned by the lifecycle tools; this operation cannot replace them.

### Coverage threshold

`hf_run_coverage` parses the percentage from the coverage command's output and records it with the gate's configured threshold. The gate fails when the measured value is below the threshold, and the report carries both numbers. If the command completes but no percentage can be parsed, the gate does not pass, the reason is recorded, and the raw output is kept.

`coverageMinimum` is non-required by default: it is reported, and it blocks shipping only when the project marks it required. A passing exit code is never treated as coverage evidence.

---

## Which tool produces evidence for which gate

Sixteen gates, each decided from a record or a measurement. "Judged from" is the authoritative input; a gate that cannot run reports `setup-required`, which is distinct from `failed` and never counted as a pass.

| Gate | Judged from | Produced by |
|---|---|---|
| `stackKnown` | State's stack status | `hf_detect_stack`, or `hf_prompt_for_stack` when detection fails |
| `specsAtomic` | Spec, question, and decision content | `hf_validate_specs`, on artifacts written by `hf_atomize_prd` and the atomic writers |
| `openQuestionsResolved` | Question records | `hf_resolve_question` |
| `planApproved` | The recorded approval and the active plan | `hf_activate_plan` |
| `tasksAtomic` | Task records | `hf_write_tasks` (validation), or `hf_update_task` afterwards |
| `testsExist` | The test map and the task's expected tests | `hf_select_tests`, `hf_generate_test_command` |
| `unitTestsPass` | The recorded unit run | `hf_run_tests` |
| `typecheckPasses` | The recorded typecheck run | `hf_run_typecheck` |
| `lintPasses` | The recorded lint run | `hf_run_lint` |
| `coverageMinimum` | Parsed percentage against the threshold | `hf_run_coverage` |
| `bddPasses` | The recorded BDD run | `hf_run_bdd` |
| `fuzzSmokePasses` | The recorded smoke run | `hf_run_fuzz` |
| `ablationSensitive` | The ablation record | `hf_run_ablation` |
| `securityReviewPasses` | `.hyperflow/verification/security-review.md` | No registry tool: `/hf-review` writes it from the secure-code-review skill |
| `specDrift` | The drift report, against a maximum of zero | `hf_detect_spec_drift` |
| `behaviorDriftForRefactor` | The behaviour-drift report, against a maximum of zero | `hf_detect_behavior_drift` |

The optional browser gate is separate from these sixteen: its evidence comes from the browser end-to-end run, and its `setup-required` status never blocks release.

---

## Current shipped state

The package ships the tool surface described above: one registry of 43 entries, registered in one host call under the `hyperflow` namespace. This table states what is true today.

| Area | Shipped today |
|---|---|
| Delivery model | One registry table of 43 entries (the PRD's 36 plus seven declared additions), registered in one host call under one namespace |
| Argument contracts | Arguments declared once in zod, converted for the host, and rejected before the handler runs |
| Contract practice | A contract test invokes every entry against a fixture root; a mismatch fails the build |
| Divergent wrappers | None; there are no wrapper files to diverge |
| Task implementation | Three lifecycle tools: begin (refuses a passing target test), record an attempt (three-attempt bound), complete (requires red-phase evidence) |
| Missing tools | None; `hf_update_task`, `hf_doctor`, and `hf_detect_project_conventions` are implemented, and `hf_doctor` reports measured counts instead of a floor |
| Phase authority | No tool can set the phase; a payload containing one is refused, and only the kernel writes it |
| Refusals | Structured refusals naming the phase, the unmet precondition, and the next legal action; nothing written |
| Evidence | Stable envelope with an `evidence` array, linked from the verification report |
| Coverage | Parsed percentage compared against the configured threshold; unparseable output does not pass |
| Plan comparison | Every re-plan writes a structured comparison; the predecessor is preserved |
| Telemetry | Append-only local events, `summary.json`, and a static report; nothing leaves the project |
| Parallel execution | Dependency- and conflict-aware parallel runs in isolated copies, with a resumable run record |
| Browser end-to-end | Optional test-map slot, runner, and gate; `setup-required` when unconfigured |

## See also

- [Command Reference](commands.md) — the 21 `/hf-*` commands that call these tools, their preconditions, and the artifacts each produces.
- [Architecture](architecture.md) — the tool registry, the host seam, and why the kernel is the only phase writer.
- [State and artifact schemas](schemas.md) — the field-level contracts for state, tasks, gates, test map, telemetry, and scheduler records referenced here.
- [Agents](agents.md) — the 16 installed agents, and the difference between an agent's judgement and a tool's execution.
- [Skills](skills.md) — the packaged techniques the model applies between tool calls, including test writing and failure compression.
- [Safety and permission model](safety.md) — the phase-scoped rules that decide which command a tool call may run, and the approvals a refusal points at.
