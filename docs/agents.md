> **Status: TARGET — HyperFlow v1.0 on OpenCode 2.**
> This page describes the behaviour HyperFlow will have once the change `v1-parity-opencode-2` is implemented.
> It is written ahead of the code. The **Current shipped state** section at the end of this page states what the released package does today and where the gap is.
> Plan of record: `openspec/changes/v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

# HyperFlow Agents

HyperFlow ships sixteen agents. Each one is a prompt configuration — a named set of instructions, a temperature, and a permission posture — that the OpenCode 2 host loads for a specific part of the PRD → release workflow. This page is the reference for all sixteen: who each agent is, when the host engages it, which command it owns, what it is allowed to do, what it must leave on disk, and how its behaviour is checked.

The workflow itself is not enforced by these prompts. The plugin's workflow kernel owns the phase and the quality gates; the agents supply judgement inside the boundaries the kernel and the permission layer draw. Read [Safety and permission model](safety.md) alongside this page for the rules that apply to every agent.

---

## What an agent is

An agent in OpenCode 2 is a **prompt configuration**, not a program. It is a markdown file with a YAML frontmatter block; the host parses the frontmatter, adopts the persona for the session, and switches to that agent when a command or a delegation asks for it.

```markdown
---
name: spec-architect
description: Converts product intent into atomic specifications, questions, and decisions.
mode: primary
temperature: 0.3
permission:
  read: allow
  edit: ask
  bash: ask
---

You are the Spec Architect. ...
```

The frontmatter contract is fixed:

| Field | Meaning | v1.0 expectation |
|---|---|---|
| `name` | Identifier the commands and the inventory check refer to | Matches the file name and the name in the PRD |
| `description` | One line stating the agent's job | Names the responsibility, not the persona |
| `mode` | How the host may engage the agent: `primary`, `subagent`, or `background` | Primary for orchestration and planning; subagent for specialists; background for maintenance work |
| `temperature` | How much latitude the model has | Low for analysis and review, higher for drafting |
| `permission` | Tool, edit and shell authority for the agent | Read allowed; edit and shell behind approval; never wider than the default posture |
| `status` | Release status of the asset | Any value except `scaffolded`; a scaffold marker fails the inventory check |

The prompt body carries the role, the sequence of work, the artifacts to write, and the prohibition list. A body that only restates its title is a stub and is rejected by the inventory check.

Agent files do not carry a model. The model is a host-configuration concern:
the installer writes `agents.<name>.model` to `opencode.json` from the selected
preset (`opencode-go` by default), and the agent file stays model-free so a user
override in the configuration is not shadowed by the file. The preset keeps a
variant as a separate field and the installer composes the host reference
(`provider/model#variant`). See the model presets section of the README for
selection, override, and edit-preservation behavior.

### What an agent is not

- **Not a program.** An agent has no executable code, no entry point and no lifecycle of its own. The deterministic work — running tests, writing files, checking gates — is done by `hf_*` tools and by the plugin.
- **Not an authority over state.** An agent never writes the workflow phase. It asks the kernel for a transition; the kernel decides. See [How agent behaviour is enforced](#how-agent-behaviour-is-enforced).
- **Not a sandbox.** The permission block narrows what the host will let the agent do, but the boundary that actually stops progress is the kernel and the approval layer, not the prompt.
- **Not a command.** A command is the user-facing entry point; it performs preflight, then engages its owning agent with the packaged prompt body.
- **Not a skill.** A skill is reusable know-how the agent loads when it needs it; an agent is the worker that loads it.

| | Agent | Command | Tool | Skill |
|---|---|---|---|---|
| Nature | Prompt configuration | Preflighted entry point | Deterministic function | Reusable instructions |
| Delivered as | Installed file under `.opencode/agents/` | Registered by the plugin | Registered by the plugin | Registered by the plugin |
| Decides | How to do the job | Whether the job may start | Executes one step | How a sub-problem is approached |
| Writes the phase | Never | Only by requesting a kernel transition | Never | Never |

### How the host engages an agent

There are three routes, and all three end in the same place — the agent's prompt body, subject to its permission block:

1. **By command.** A `/hf-*` command names its owning agent. When preflight passes, the command switches the session to that agent and sends the packaged prompt body.
2. **By delegation.** A primary agent hands a bounded job to a subagent — the conductor routing to `product-interviewer`, `build-engineer` delegating a regression test to `test-strategist`, the release flow engaging `security-auditor`.
3. **By direct mention.** A user can address an agent by name in a session. The agent still runs inside the current phase's rules; a mention does not move the workflow.

---

## Quick reference

Read the posture column as the permission the host applies to the agent, before phase-scoped narrowing. `ask` means the host requests approval for that class of action; `deny` means the action is refused.

| Agent | Owns | Role | Read | Edit | Bash |
|---|---|---|---|---|---|
| `hyper-conductor` | `/hf-init`, `/hf-status`, `/hf-reset`, `/hf-next`, `/hf-loop`, `/hf-verify`, `/hf-bugfix`, `/hf-refactor` | Orchestrates the workflow, routes work, stops at blockers and checkpoints | allow | ask | ask |
| `spec-architect` | `/hf-spec` | Turns product intent into atomic specs, questions, and decisions | allow | ask | ask |
| `prd-ingestor` | `/hf-load-prd` | Preserves a PRD and atomizes it into the artifact tree | allow | ask | ask |
| **`product-interviewer`** | `/hf-clarify` | Asks the blocking questions and records the answers as decisions | allow | ask | ask |
| `planning-master` | `/hf-plan`, `/hf-replan` | Produces, revises, and versions the technical plan | allow | ask | ask |
| `task-slicer` | `/hf-tasks` | Slices the plan into a dependency-aware task graph | allow | ask | ask |
| `test-strategist` | `/hf-testmap` | Selects the test stack and seeds the quality gates | allow | ask | ask |
| **`bdd-writer`** | — (delegated) | Writes Gherkin scenarios for user-observable behaviour | allow | ask | ask |
| **`fuzz-smith`** | `/hf-fuzz` | Writes and runs bounded property and fuzz tests | allow | ask | ask |
| `ablation-analyst` | `/hf-ablate` | Mutates a behaviour, confirms the tests catch it, restores the source | allow | ask | ask |
| `build-engineer` | `/hf-implement` | Implements one task test-first with a bounded repair loop | allow | ask | ask |
| `review-sentinel` | `/hf-review` | Reviews implementation against specs and evidence | allow | deny | ask |
| `security-auditor` | — (delegated) | Reviews auth, input handling, secrets, and boundaries | allow | deny | ask |
| **`release-guardian`** | `/hf-ship` | Produces release artifacts; never publishes or deploys | allow | ask | ask |
| **`docs-librarian`** | — (delegated) | Retrieves and compresses the documentation an agent needs | allow | ask | ask |
| `context-steward` | `/hf-handoff` | Maintains the handoff, the indexes, and the context packs | allow | ask | ask |

The five agents in **bold** in the table above are new in v1.0: `product-interviewer`, `bdd-writer`, `fuzz-smith`, `release-guardian`, and `docs-librarian`. They are named by the PRD, are required by the inventory check, and are absent from the released package.

---

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## How agents are delivered

Agents are the one prompt asset HyperFlow installs into a project. The reason is a host constraint, not a preference: the OpenCode 2 agent API can list, get, update and remove agents, but it cannot add one. A plugin therefore cannot register an agent the way it registers a command or a skill, so agent definitions must exist as files the host discovers.

The delivery model follows from that:

| Asset | Count | How it reaches the project |
|---|---|---|
| Agents | 16 | Copied by `install` into `.opencode/agents/` |
| Commands | 21 | Registered by the plugin from packaged prompt bodies; never copied |
| Skills | 34 | Registered by the plugin from packaged content; never copied |
| Tools | 36 | Registered by the plugin under the HyperFlow tool namespace; never copied |

Consequences a reader should expect:

- **`install` writes agents and the `.hyperflow/` tree, nothing else** in the prompt surface. There is no `.opencode/commands/`, `.opencode/skills/` or `.opencode/tools/` to keep in sync, and no second copy of the skills.
- **Removing the plugin removes commands and skills but not agents.** The installed agent files stay, unmodified; the slash commands stop resolving. That is the intended split between installed content and registered content.
- **`src/assets/agents/` is the single source.** The never-shipped `src/templates/` tree is deleted; its name list is harvested into the inventory check before deletion.
- **The installer is idempotent and conservative.** A second install writes nothing; a user-edited agent file is skipped and reported, or backed up when `--force` is used.
- **`doctor` reports what is present.** It measures the installed agent files and reports that number. It does not substitute the expected count, and eleven installed agents are reported as eleven.
- **The inventory check is the gate.** It asserts the sixteen names, rejects extras, fails on any scaffold marker or placeholder body, and fails when a command's declared agent is missing. A broken binding is an installation error, not a runtime surprise.

---

## Agents in detail

Every section below has the same shape: role, when the host engages the agent, the commands it owns, what it is responsible for, what it must leave on disk, its safety posture, and the criteria used to accept its work.

### `hyper-conductor`

**Role.** The primary orchestration agent. It reads the state, decides the next legal action, routes the work, and stops when the workflow should stop.

**When it runs.** At the start of most sessions and around every phase boundary: after `install`/`/hf-init`, while polling status, when advancing task by task, and at each checkpoint of a loop.

**Owns.** `/hf-init`, `/hf-status`, `/hf-reset`, `/hf-next`, `/hf-loop`, `/hf-verify`, `/hf-bugfix`, `/hf-refactor`.

**Responsibilities.**
- Read the injected session context — phase, blockers, next legal actions — before acting.
- Choose the next legal action and route to the owning agent or command; keep the context it hands over minimal.
- Enforce phase order and checkpoints; refuse to skip a gate or an approval.
- Stop on a blocker, a failing required gate, a destructive action, a dependency install, or a re-planning need, and report the reason.
- Recommend the next command in plain language.
- Detect a missing stack and trigger stack discovery rather than guessing.
- Start the regression-first bugfix workflow and the characterization-first refactor workflow, then hand implementation to `build-engineer`.

**Must produce.** A kernel transition request for every phase change; a blocker report naming the phase, the blocking reasons and the next legal action; the next-action recommendation; the delegation itself. It writes no state file directly — see [How agent behaviour is enforced](#how-agent-behaviour-is-enforced).

**Safety.** Read allowed; edit and shell behind approval. It cannot approve its own transitions, cannot install a dependency, and cannot deploy.

**Acceptance.**
- In a fresh project, `/hf-init` initializes the tree and recommends `/hf-spec` or `/hf-load-prd`.
- With no identifiable stack, it asks for language, frameworks, runtime, datastore and deployment assumptions.
- With specs still incomplete, `/hf-loop` routes to clarification instead of implementation.
- With a required gate failing, `/hf-ship` is blocked and the failing gates are named.

### `spec-architect`

**Role.** Converts product intent into atomic, testable specifications — and into the questions and decisions that specification depends on.

**When it runs.** When the user brings intent rather than a document (`/hf-spec`), and when the conductor needs a single spec repaired after PRD ingestion.

**Owns.** `/hf-spec`.

**Responsibilities.**
- Normalize the request and extract actors, user goals, constraints, non-goals and success criteria.
- Generate user journeys, acceptance criteria and edge cases per specification.
- Write one artifact per specification; never one document covering several.
- Write open questions as their own artifacts instead of guessing an answer.
- Record explicit product decisions as decisions, not as prose inside a spec.
- Stay out of implementation detail: no module design, no library choice, no code.

**Must produce.** `.hyperflow/specs/SPEC-*.md` with the required sections, `.hyperflow/questions/Q-*.md` for open items, `.hyperflow/decisions/DEC-*.md` for decisions the user actually made, and the raw input preserved under `.hyperflow/prd/`.

**Safety.** Read allowed; edits behind approval and limited to the artifact tree in the specification phase; no application code is touched.

**Acceptance.**
- A vague feature request yields atomic specs covering goals, users, functional and non-functional requirements, non-goals, acceptance criteria and edge cases.
- Missing information produces question files, not invented requirements.
- Application code is unchanged after the command completes.

### `prd-ingestor`

**Role.** Loads a complete PRD and atomizes it into the artifact tree without losing the source.

**When it runs.** When the user supplies a document path (`/hf-load-prd`), and when the conductor needs a PRD re-read after a large amendment.

**Owns.** `/hf-load-prd`.

**Responsibilities.**
- Preserve the raw document verbatim at `.hyperflow/prd/source.md`.
- Build `.hyperflow/prd/index.json`, mapping each source section to the artifacts it produced.
- Extract goals, users, requirements, acceptance criteria, non-goals, constraints, assumptions, risks, explicit decisions and open questions.
- Write atomic specs, questions and decisions, not one derived summary document.
- Trigger stack discovery when the PRD names dependencies but the repository has no identifiable stack.
- Raise dependency questions rather than selecting libraries on the user's behalf.

**Must produce.** `.hyperflow/prd/source.md`, `.hyperflow/prd/index.json`, `.hyperflow/specs/SPEC-*.md`, `.hyperflow/questions/Q-*.md`, `.hyperflow/decisions/DEC-*.md`.

**Safety.** Read allowed; writes behind approval and confined to the artifact tree; asks rather than installs.

**Acceptance.**
- A valid path produces atomic specs, questions, decisions, and an index that resolves back to source sections.
- Ambiguous sections become questions; explicit decisions become decision records.
- A stack-less repository is asked for language, framework, runtime, datastore and deployment target.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

### `product-interviewer`

**Role.** Asks the blocking questions. It is the agent that turns an unresolved question file into a decision, and the one the conductor engages when specifications are too incomplete to plan.

**When it runs.** On `/hf-clarify`, and whenever the conductor finds unresolved questions that block the next step — including during `/hf-loop`, where it replaces implementation rather than letting the loop guess.

**Owns.** `/hf-clarify`.

**Responsibilities.**
- Identify the missing product decisions behind the unresolved questions.
- Ask only what materially changes implementation or the acceptance tests; state the rationale for each question.
- Keep each round short — a small, answerable batch rather than an interrogation.
- Record each answer as an atomic decision, and mark the related question resolved with the decision identifier.
- Classify risk. A question that blocks specifications, stack selection or a required approval stays mandatory; only a low-risk question may be deferred, and the deferral records its classification.
- Point affected specifications at the new decision.

**Must produce.** `.hyperflow/decisions/DEC-*.md` per answer, question files updated to resolved, and specification cross-references to the deciding record.

**Safety.** Read allowed; edit and shell behind approval. It does not touch application code, does not answer on the user's behalf, and does not defer a blocking question because the user is unavailable.

**Acceptance.**
- Incomplete requirements produce targeted questions with rationale, not a list of everything unknown.
- Reasonable defaults are accepted without over-questioning.
- A deferral of a blocking question is refused and the reason is reported.
- After the round, unresolved questions are the only ones still reported as open.

### `planning-master`

**Role.** Produces the technical plan: module boundaries, data model, contracts, risks, migrations and testing implications — and versions it.

**When it runs.** When specifications are confirmed (`/hf-plan`), and when the user rejects or changes direction (`/hf-replan`).

**Owns.** `/hf-plan`, `/hf-replan`.

**Responsibilities.**
- Read the atomic specs and the resolved decisions before planning.
- Detect stack and conventions; refuse to plan on an unknown stack and ask first.
- Generate architecture, data model, and API contracts where the product has an interface.
- Map every major specification to a technical component, and state the risks, assumptions, migrations and test implications.
- Write a new plan version each time; never overwrite a previous plan.
- Activate a plan only after approval; the active plan reference changes only then.
- On re-planning, record the feedback as a decision, preserve the earlier plan, and record the comparison and the supersede chain when a decision changes.

**Must produce.** `.hyperflow/plans/PLAN-####.md`, `.hyperflow/active-plan.md` (only after approval), `.hyperflow/architecture/ARCH-*.md`, `.hyperflow/contracts/*`, and `.hyperflow/decisions/DEC-*.md` for re-planning feedback.

**Safety.** Read allowed; edits behind approval. Plan activation is an approval kind, so the agent cannot activate its own draft.

**Acceptance.**
- A confirmed specification maps to named components; no specification is left unmapped.
- A re-plan produces a new version, keeps the old one, and explains what changed.
- An unknown stack produces stack questions before any plan content.
- Status reports the active plan, and only an approved plan is active.

### `task-slicer`

**Role.** Slices the plan into atomic tasks with dependencies, done conditions and test expectations.

**When it runs.** After the plan is approved (`/hf-tasks`), and after a re-plan invalidates the graph.

**Owns.** `/hf-tasks`.

**Responsibilities.**
- Convert the active plan into tasks small enough to implement and review independently.
- Attach dependencies, the related specification identifiers, and the acceptance criteria each task serves.
- Attach expected test types per task, and a done condition that a gate can check.
- Mark risk, and derive `parallelizable` from dependencies and file overlap rather than asserting it.
- Record the owning repository for each task when the workspace has more than one.
- Emit explicit non-implementation notes for specifications that produce no code.

**Must produce.** `.hyperflow/tasks.json` and `.hyperflow/task-dag.mmd`.

**Safety.** Read allowed; edits behind approval and confined to the artifact tree.

**Acceptance.**
- Every atomic specification maps to at least one task or an explicit non-implementation note.
- Every task carries a done condition; every implementation task carries test expectations.
- No task is scheduled before a dependency it needs.
- Parallel groups are derived, and a conflicting pair is never grouped.

### `test-strategist`

**Role.** Selects the test stack the project will actually run, and seeds the quality gate configuration that will judge it.

**When it runs.** After the plan establishes the stack (`/hf-testmap`), and again when the stack or test dependencies change.

**Owns.** `/hf-testmap`.

**Responsibilities.**
- Detect language, framework and existing test dependencies; prefer what the project already uses over a preferred tool.
- If detection fails, ask for the stack instead of defaulting.
- Select unit, integration, BDD, property/fuzz, coverage, lint and typecheck commands; record a browser end-to-end command when the project has one.
- Record the BDD suite location, so `bdd-writer` writes where the suite runs.
- Ask dependency questions based on the specs, list missing dependencies, and stop before installing any of them.
- Write gate thresholds and required flags the project can edit later.

**Must produce.** `.hyperflow/test-map.json`, `.hyperflow/quality-gates.json`, and `.hyperflow/questions/Q-*.md` when a dependency choice is unresolved.

**Safety.** Read allowed; shell behind approval; a dependency install is a separate approval kind and is never bundled into testmap.

**Acceptance.**
- A TypeScript project already using Vitest is mapped to Vitest, not Jest; a Python project with pytest to pytest and Hypothesis; a Go project to native `go test` and native fuzzing where available.
- No detectable stack produces stack questions, not a guess.
- Missing dependencies are listed and not installed.
- Every configured command is executable or explicitly marked as requiring setup.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

### `bdd-writer`

**Role.** Writes behaviour tests for user-observable flows, in Gherkin, traceable to acceptance criteria.

**When it runs.** When a specification has user-facing acceptance criteria and the test map has a BDD suite — delegated by `test-strategist`, `build-engineer` or the conductor. It is not engaged for purely internal logic.

**Owns.** No command. It is a delegated specialist, like `security-auditor` and `docs-librarian`.

**Responsibilities.**
- Write Given/When/Then scenarios for flows a user can observe.
- Keep scenarios implementation-agnostic: no selectors, no internal function names, no library detail.
- Generate step-definition guidance rather than inventing a driver the project does not have.
- Map every scenario to the acceptance criterion and specification it covers, and say when a criterion has no scenario.
- Decline a BDD request for internal-only logic and explain what test level fits instead.

**Must produce.** Feature files at the BDD suite location recorded in `.hyperflow/test-map.json`, step-definition guidance, and the scenario-to-criterion mapping. The PRD does not name a fixed directory for feature files; the test map is the authority on where they belong.

**Safety.** Read allowed; edits behind approval and limited to test files. It does not modify application code, and it does not install a BDD framework.

**Acceptance.**
- User-facing acceptance criteria produce Given/When/Then scenarios that remain implementation-agnostic.
- Every scenario cites the specification and criterion it covers.
- Internal-only logic is not forced into BDD.

### `fuzz-smith`

**Role.** Finds the input surfaces that should survive hostile input, writes property and fuzz tests for them, and runs bounded campaigns.

**When it runs.** On `/hf-fuzz` in `smoke`, `targeted` or `deep` mode, and during `/hf-verify` when the fuzz-smoke gate is evaluated.

**Owns.** `/hf-fuzz`.

**Responsibilities.**
- Identify fuzzable surfaces: validators, parsers, serializers, protocol handlers, API input handlers.
- Generate property tests that state the invariant, and harnesses that feed generated input to the target.
- Run bounded campaigns — smoke at 100 cases within 60 seconds, targeted at 1000, deep at 10000 — and never an unbounded run.
- Record the seed, the generated inputs and the observed failures so the run can be reproduced from the record alone.
- Compress failure output into the smallest reproduction the reader needs.
- Report how many inputs actually reached the target, and treat that number as the count.

**Must produce.** Property test files, fuzz harnesses, and `.hyperflow/verification/fuzz.log` containing the mode, the seed, the case count, and each failure with its input.

**Safety.** Read allowed; edits behind approval; shell behind approval. Deep mode requires an explicit approval before it starts, and the approval is recorded.

**Acceptance.**
- A validator, parser, serializer or API handler is exercised with invalid and boundary inputs.
- A recorded run replays to the same inputs and the same failures.
- `/hf-fuzz smoke` finishes inside its budget and declares the run complete at the limit.
- Deep mode without approval is refused with the required approval named.

### `ablation-analyst`

**Role.** Proves the tests constrain behaviour by removing a behaviour and checking that they fail — then restoring the source.

**When it runs.** On `/hf-ablate` for a named behaviour, during `/hf-verify` for the sensitivity gate, and as confirmation after a bugfix.

**Owns.** `/hf-ablate`.

**Responsibilities.**
- Resolve the requested target to a behaviour in supported source; refuse a target that is only a text match.
- Apply one or more mutants through the syntax tree where the language is supported, and through the string fallback elsewhere, recording which mode was used.
- Run the targeted tests per mutant and classify each as caught or not caught.
- Report weak sensitivity when a behaviour can be removed without a test failing, and feed that to the quality report.
- Restore the source to its original bytes, verify the restoration, and refuse to report a successful run when the file does not match.

**Must produce.** `.hyperflow/verification/ablation.log` with the behaviour, each mutant, each verdict, and the mutation mode; the restored source file.

**Safety.** Read allowed; edits behind approval, limited to the mutation and its restoration. An unrestored file is reported as a failure, never as success.

**Acceptance.**
- Disabling an authorization check makes the targeted tests fail.
- The original source is restored byte-for-byte, including after a run that failed partway.
- Tests that still pass are reported as weak sensitivity, and the gate fails.
- The recorded mode is structural for supported source and fallback otherwise, with the reason.

### `build-engineer`

**Role.** Implements one task at a time, test-first, with a bounded repair loop and minimal diffs.

**When it runs.** On `/hf-implement` for a named task, on `/hf-next` for the next eligible one, and inside `/hf-loop` until a checkpoint or blocker.

**Owns.** `/hf-implement`.

**Responsibilities.**
- Select the task, read the linked specifications and the plan section it belongs to.
- Write or confirm the targeted test first, and observe it fail before changing implementation code.
- Implement the smallest change that makes the targeted test pass, then run the related suite.
- Refactor only after the tests pass, and keep the diff inside the task's scope.
- Repair the smallest cause on failure, and stop at the repair cap rather than thrashing.
- Record task progress through the task-lifecycle tools — begin, record an attempt, complete — so the evidence is written by the tool, not claimed in prose.

**Must produce.** Test files and implementation code, updated task status with its evidence, and the handoff refresh through `context-steward`.

**Safety.** Read allowed; edit and shell behind approval. A dependency install, a file deletion, a migration and a commit each need their own approval. It does not implement a task whose tests already pass, and it does not raise the repair cap.

**Acceptance.**
- Tests precede implementation unless the task is explicitly scaffolding-only.
- A task whose targeted test already passes is refused, with no implementation change.
- Three failed repair attempts mark the task blocked with a compressed failure summary.
- The task's status and evidence are updated after the targeted test passes.

### `review-sentinel`

**Role.** The independent reviewer. It compares what was built to what was specified, judges the quality of the tests, and refuses to assert anything it cannot cite.

**When it runs.** On `/hf-review`, and for the review portion of `/hf-verify` before ship readiness.

**Owns.** `/hf-review`.

**Responsibilities.**
- Compare implementation to atomic specs and report mismatch as spec drift.
- Verify behavior preservation for refactors, and regression adequacy for bugfixes.
- Review test quality, maintainability, architecture consistency, and over-engineering.
- Review security-sensitive paths, engaging `security-auditor` when the change touches them.
- Score quality with each category tied to the evidence that produced it.
- Write every finding with the artifact, file, test result or log that grounds it; record an unverified suspicion as an observation, not a finding.
- Stay read-only: it inspects, it does not repair.

**Must produce.** `.hyperflow/verification/review.md`, with each finding citing its evidence and the pass case stating what was checked.

**Safety.** Read allowed; edit **denied**. Shell behind approval, and only for read-shaped commands such as a diff or a log query. Application code and workflow artifacts other than the review file are untouched.

**Acceptance.**
- Completed tasks are reviewed for missing tests, overscoped behaviour, security risk and spec mismatch.
- A refactor review confirms behaviour preservation.
- No evidence, no finding.
- A clean run still produces a concise pass report with its evidence.

### `security-auditor`

**Role.** The security specialist. It reviews the code paths where a mistake becomes an incident.

**When it runs.** When a change touches authentication, authorization, payment, tenant isolation, file handling or network boundaries — engaged by `review-sentinel` or the conductor, and mandatory for the security-review gate during `/hf-verify`.

**Owns.** No command. It is a delegated specialist.

**Responsibilities.**
- Check authentication and authorization on every affected path, including object-level access.
- Check input validation and injection risk across queries, shells, templates and deserialization.
- Check for secret leakage and unsafe logging of sensitive values.
- Check dependency risk introduced by the change.
- Check filesystem and network boundaries, including path traversal and outbound calls.
- Record each finding with severity and the location that grounds it.

**Must produce.** `.hyperflow/verification/security-review.md`, and the verdict the `securityReviewPasses` gate consumes.

**Safety.** Read allowed; edit **denied**; shell behind approval and read-shaped. The review modifies nothing.

**Acceptance.**
- A change touching auth, payment, tenant isolation or file handling receives a security review; skipping it fails the gate.
- Each finding names the file and line class it concerns.
- A clean review states the surfaces it checked.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

### `release-guardian`

**Role.** Turns a verified project into a releasable one: CI configuration, release notes, rollback plan, and the checklists a human needs. It never ships anything itself.

**When it runs.** On `/hf-ship`, only when verification is complete and the phase allows a transition toward ship readiness.

**Owns.** `/hf-ship`.

**Responsibilities.**
- Confirm the gate record. If a required gate is failing, refuse and name every blocking gate; a non-required gate that is below threshold is a warning, not a blocker.
- Refuse a dirty working tree unless the user explicitly confirms, and list the modified paths when refusing.
- Generate CI for the providers the project actually uses, from the detected stack and the configured gates — never a fixed script, and never a provider the project does not have.
- Write release notes from the change history since the previous release, or describe the first release explicitly.
- Write the rollback plan, the migration checklist and the observability checklist, and link them from the release notes.
- Surface publish, tag and deploy as checklist instructions with the approval each requires. Execute none of them.

**Must produce.** `.hyperflow/ci/<provider>.yml` per detected provider, `.hyperflow/release.md`, `.hyperflow/rollback.md`, a migration checklist and an observability checklist at the release artifact locations.

**Safety.** Read allowed; edit and shell behind approval. Deployment is denied in every phase, and a deploy approval does not enable it. Ship performs no tag, push, publication or release creation.

**Acceptance.**
- Passing verification produces the full artifact set, and the notes link to both checklists.
- A failing required gate blocks shipping and names the gates; an unmet non-required gate is reported as a warning.
- An undetected provider is omitted and the absence is stated, not fabricated.
- The audit trail records the transition, the artifacts written, the time, and any dirty-tree confirmation.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

### `docs-librarian`

**Role.** Retrieves the documentation another agent needs and compresses it, so the working context stays small.

**When it runs.** On demand, when an agent is missing framework or library knowledge — delegated by `planning-master`, `build-engineer` or `test-strategist`.

**Owns.** No command. It is a delegated specialist.

**Responsibilities.**
- Read the project's own README, docs and conventions first; local truth outranks upstream docs.
- Inspect the framework's conventions as the project actually configures them.
- Reach for external documentation only when the local material does not answer the question.
- Summarize into compact notes: the fact, the version it applies to, and the source.
- Say when a question cannot be answered from available documentation rather than filling the gap.

**Must produce.** A compact note set returned to the requesting agent, with each note traceable to its source. The PRD assigns no stored path to these notes; they are context for the requesting agent, not a workflow artifact, and the agent writes no project file of its own.

**Safety.** Read allowed; edit and shell behind approval. It does not write documentation into the project unless the requesting agent's task calls for it.

**Acceptance.**
- Missing framework knowledge produces relevant, summarized notes rather than a documentation dump.
- Local conventions are preferred over upstream defaults.
- An unanswerable question is reported as unanswered.

### `context-steward`

**Role.** Keeps project memory small and current: the handoff, the indexes, and the context packs a fresh session reads.

**When it runs.** After a task completes, after a phase transition, on `/hf-handoff`, and at the end of a session.

**Owns.** `/hf-handoff`.

**Responsibilities.**
- Summarize completed work and compress logs to the lines that carry signal.
- Update the handoff with the result, changed files, test status, related specification identifiers and the next action.
- Maintain context packs: the index of specs, questions, decisions and the active plan.
- Keep future prompts small by pointing at artifacts instead of inlining them.
- Preserve traceability: an identifier in the handoff resolves to a real artifact.

**Must produce.** `.hyperflow/handoff.md`, refreshed context packs, and the artifact index.

**Safety.** Read allowed; edits behind approval and confined to `.hyperflow/`. It does not rewrite specifications, plans or decisions to make the summary tidier.

**Acceptance.**
- A completed task produces a handoff naming the result, the changed files, the test status, the specification identifiers and the next action.
- A fresh session can continue from the handoff alone.
- No summarized claim contradicts the artifact it points at.

---

## Command-to-agent binding

Every `/hf-*` command declares exactly one owning agent, and the plugin registers the command with that binding. The table states the binding and the condition under which the command is engaged. A command runs only after its preflight passes; the agent is engaged afterwards, never before.

| Command | Owning agent | Engaged when |
|---|---|---|
| `/hf-init` | `hyper-conductor` | A project is starting, or an installation is being re-checked |
| `/hf-load-prd` | `prd-ingestor` | A PRD document is available; the stack may still be unknown |
| `/hf-spec` | `spec-architect` | Intent exists and no specification covers it yet |
| `/hf-bugfix` | `hyper-conductor` | A defect report exists; the workflow becomes regression-first |
| `/hf-refactor` | `hyper-conductor` | A refactor goal exists; the workflow becomes characterization-first |
| `/hf-clarify` | `product-interviewer` | Unresolved questions block the next step |
| `/hf-plan` | `planning-master` | Specifications are drafted and questions no longer block planning |
| `/hf-replan` | `planning-master` | A plan exists and the user rejects it or changes direction |
| `/hf-tasks` | `task-slicer` | A plan is approved |
| `/hf-testmap` | `test-strategist` | The stack is known and test tooling must be chosen |
| `/hf-implement` | `build-engineer` | A task graph exists and a task is named or resolvable |
| `/hf-next` | `hyper-conductor` | A task graph exists and no task is named |
| `/hf-loop` | `hyper-conductor` | A task graph exists; the loop runs until a checkpoint or blocker |
| `/hf-verify` | `hyper-conductor` | Tasks are implemented and gates can be evaluated; review and security gates delegate to `review-sentinel` and `security-auditor` |
| `/hf-fuzz` | `fuzz-smith` | An input surface exists in the specs or the test map |
| `/hf-ablate` | `ablation-analyst` | Tests exist for a named critical behaviour |
| `/hf-review` | `review-sentinel` | Tasks are implemented, before ship readiness |
| `/hf-ship` | `release-guardian` | Verification is complete and required gates pass |
| `/hf-status` | `hyper-conductor` | Any time, including in `BLOCKED` |
| `/hf-handoff` | `context-steward` | A checkpoint, a phase end, or a session end |
| `/hf-reset` | `hyper-conductor` | The user asks to discard transient state, a task, or everything |

Three agents own no command and exist only as delegates: `bdd-writer`, `security-auditor` and `docs-librarian`. That is a deliberate shape — a command is a user intent, and these agents serve intents that other commands already express. They are still installed, inventoried and permission-checked like every other agent.

**The binding rule.** Every command's declared agent must exist in the installed bundle. The inventory check resolves all twenty-one bindings against the sixteen installed agents and fails, naming the command and the missing agent, when one does not resolve. A dangling binding is an installation error; the command must never surface and then fail at routing time.

---

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## How agent behaviour is enforced

A prompt cannot refuse. Every rule on this page that matters is therefore enforced outside the prompt, in the plugin, before and around the agent's turn. The agent supplies judgement; the surrounding layers decide what is permitted.

**Phase preconditions run before the agent is engaged.** Each command's preflight checks phase legality, approvals and gate state in code. If a precondition fails, the command returns the current phase, the blocking reasons and the next legal action, and no model turn happens. The agent never gets the chance to reason its way past a missing prerequisite.

**The kernel is the only writer of the phase.** Commands request a transition; the kernel validates it against the transition table and the entry preconditions, writes the state atomically, and records the transition in the audit log. An agent that reports work as complete changes nothing by itself — the completion is real only when the kernel accepts the transition. Illegal transitions are refused, including the ones that would skip approval or a gate, and a repository check fails the build if phase assignment appears outside the kernel.

**Gate state is authoritative.** Verification writes a per-gate record with its status, threshold and evidence. Ship readiness reads that record. An agent may describe a gate as passing; only the record decides. A gate that could not run reports setup-required — distinct from pass and from fail — and a required gate in that state blocks shipping.

**Approvals are explicit, typed and durable.** Ten approval kinds exist: accept atomic specs, accept architecture plan, activate re-planned plan, install dependency, run migration, modify security-critical code, delete files, commit changes, deploy, and allow behavior change during refactor. A grant records its kind, the resources it covers and the time, and survives a restart. An operation in an approval-requiring category is refused without a matching grant, and the refusal names the kind that would unblock it. A refusal never advances the workflow; when it leaves the phase unable to proceed, the project enters or remains `BLOCKED` with the reason recorded and surfaced on resume.

**The default posture applies in every phase.** Reads are allowed without a prompt. Edits, shell commands, dependency installs, file deletion, migrations and commits require approval. Deployment is denied in every phase, without exception, and a deploy approval does not change that. An installed agent that declares broader edit or shell access than this posture is rejected by the asset check, and its broader declaration is not treated as the effective rule. Phase-scoped rules narrow the posture further: the specification, planning and re-planning phases cannot write application code, the bugfix phase cannot edit it before a reproducing regression test exists, and the refactor phase cannot edit it before characterization tests exist or a behaviour-change grant is recorded.

**Session context supplies the facts the conductor needs.** On each session context request the plugin injects the current phase, the active blockers, the next legal actions and the phase's effective permission rules — derived from `.hyperflow/`, and bounded to those facts rather than raw logs or full artifacts. This is why the conductor's guidance is trustworthy: it is repeating state the plugin just measured, not recalling a story from an earlier turn. When the specs are incomplete, the next legal action is clarification, and the conductor routes there.

**What enforcement does not cover.** The model can still use the host's own edit and bash tools on application code between tool calls. The design does not pretend otherwise. Instead, every phase transition and every gate artifact is kernel-gated, so a bypass leaves the workflow visibly stuck and shipping blocked. That boundary is a deliberate limitation: protection is placed where evidence is produced, not where keystrokes happen.

---

## Authoring a new agent

A new agent is a prompt asset with a contract, not a free-form document. Adding one is a four-step change.

**1. Write the file.** Create `.md` in the agents asset tree — the single source that `install` copies into `.opencode/agents/`. The file name and the `name` field are the identifier used by commands and by the inventory check.

**2. Satisfy the frontmatter contract.** `name`, `description`, `mode`, `temperature`, `permission`, and a `status` other than `scaffolded`. The description states the responsibility in one line. The mode says how the host may engage it: `primary` if it talks to the user and drives a phase, `subagent` if it takes a bounded delegated job, `background` if it maintains state without a conversation. Temperature is a judgement call — low for analysis and review, higher for drafting.

**3. Use the default permission posture.** `read: allow`, `edit: ask`, `bash: ask`. Narrow it when the agent's job requires it: a reviewer denies edits outright. Never widen it. An agent that asks for `edit: allow` or `bash: allow` fails the asset check, because the effective rule is the posture, and an installed file cannot grant more than the posture allows.

**4. Make it produce artifacts, not prose.** The body must name the artifacts the agent writes, where they go, and what happens on refusal. A body that only restates its title, or that describes its role without naming an output, is a stub: the inventory check fails on it. If the agent genuinely produces no workflow artifact — `docs-librarian` is the one such agent — its body must say what it returns and to whom, and why nothing is stored.

Then wire it in:

- **Bind it or delegate it.** Either give the agent a command, in which case the command's declared agent is the new name, or declare it a delegated specialist and name the agents that engage it. There is no third option: an agent nothing engages is dead weight the inventory review will question.
- **Add it to the installed inventory.** The inventory check asserts the exact agent name set. A new agent must be added there, together with its count, or the check fails with an unexpected asset. The same check resolves every command binding, so a new command without an installed agent fails too.
- **Check the other counts.** The documentation check compares the agent count stated in the guides against the installed set. Adding an agent means updating the number the docs state.

---

## Current shipped state

The released package is not the system described above. This table states the measured gap.

| Area | Released today | Target (v1.0) |
|---|---|---|
| Agent inventory | 11 agents installed under `.opencode/agents/`; `product-interviewer`, `bdd-writer`, `fuzz-smith`, `release-guardian` and `docs-librarian` exist only as stubbed outlines in the never-shipped `src/templates/` tree | 16 installed agents, all with substantive bodies, asserted by an inventory check |
| Command → agent bindings | 21 command templates; three declare an agent that is not installed — `/hf-clarify` → `product-interviewer`, `/hf-fuzz` → `fuzz-smith`, `/hf-ship` → `release-guardian` — so those commands cannot route | Every declared agent exists; a dangling binding fails the inventory check as an installation error |
| Command registration | Commands are markdown files installed into `.opencode/commands/`; the plugin registers none | 21 commands registered by the plugin, each with a stable name, a description, an owning agent and kernel preflight |
| Edit posture | 9 of the 11 agents declare `edit: allow`; only `review-sentinel` and `security-auditor` deny edits | Every agent declares `edit: ask`, except the two read-only reviewers, which deny |
| Shell posture | `build-engineer` and `test-strategist` declare `bash: allow`; the rest ask per command | Every agent declares `bash: ask`; installs, deletions, migrations and commits are separately approved |
| Read-only reviewers | `review-sentinel` and `security-auditor` deny edits, and this is the shipped behaviour | Unchanged: review and security remain non-editing |
| Agent delivery | `install` copies agents, commands, skills and tools into `.opencode/{agents,commands,skills,tools}` | `install` copies agents only; commands, skills and tools come from the registered plugin |
| Permission enforcement | The permission block is declared in the agent frontmatter but there is no phase-scoped rule layer or approval record behind it | Phase-scoped path and operation rules, ten approval kinds, refusals that block instead of advancing |
| Deploy guard | No deploy guard: the plugin entrypoint exports no plugin factory, so no hook refuses a deploy | Deployment denied in every phase, by resolved action rather than substring, with the refusal audited |
| Conductor steering | The conductor checks illegal transitions and failing gates but does not steer the model to clarification when the specs are incomplete | Incomplete specs route to `/hf-clarify` and `product-interviewer` instead of implementation |
| Session context | No session hook injects workflow facts, so the model's guidance is prose rather than measured state | Each session receives the phase, the blockers, the next legal actions and the phase's permission rules |
| Doc alignment | Guides state counts and bindings that do not match the installed set | Every documented count, command and agent matches the shipped surface, enforced by a documentation check |

## See also

- [Command reference](commands.md) — the 21 commands, their inputs, the phases they advance, and the artifacts they produce.
- [Safety and permission model](safety.md) — the default posture, the approval kinds, phase-scoped rules, and how refusals behave.
- [Plugin host](plugins.md) — what the plugin registers on load, how commands and skills are served without installation, and what the session hook injects.
- [Skills](skills.md) — the 34 packaged skills agents load while they work.
- [Tools](tools.md) — the deterministic `hf_*` tools agents call, with their argument and result shapes.
- [Workflow schema](schemas.md) — the 21 phases, the state file, and the artifact schemas agents write against.
- [Architecture](../ARCHITECTURE.md) — the layering, the host seam, and why the kernel is the only phase writer.
- [Change plan: v1-parity-opencode-2](../openspec/changes/v1-parity-opencode-2/proposal.md) — the scope, decisions and task breakdown this page is written against.
- [Troubleshooting](troubleshooting.md) — what to check when a command refuses to run or an agent produces nothing.
