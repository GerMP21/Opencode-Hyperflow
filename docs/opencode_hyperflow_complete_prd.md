# Product Requirements Document: OpenCode HyperFlow Addon

> **Document status: baseline contract for the v1.0 plan.**
> This PRD (v1.1, Draft) is the requirement source for the change [`v1-parity-opencode-2`](../openspec/changes/archive/2026-11-24-v1-parity-opencode-2/proposal.md). Sixteen decisions recorded in that change's proposal close the questions this PRD leaves open — most importantly: the target is **OpenCode 2.x only**, browser automation is delivered as an MCP registration plus an optional end-to-end gate, multi-repository support is one task graph with a per-task repository field, and the release capability never deploys. Where this document and those decisions disagree, the decisions win and this document is amended at archive time.
> The PRD's own acceptance criteria (§27) are the release floor for v1.0; the seven v1.0 scope lines in §23.4 are one-liners that the change implements as minimal, explicitly-scoped capabilities.

## 1. Product identity

**Product name:** OpenCode HyperFlow  
**Package name:** `opencode-hyperflow`  
**Product type:** OpenCode addon / workflow plugin bundle  
**Primary platform:** OpenCode  
**Target users:** AI-assisted software developers, technical founders, software teams, AI coding workflow builders, internal platform teams  
**Document status:** Draft PRD  
**Version:** 1.1  

---

## 2. Executive summary

OpenCode HyperFlow is a minimal-command, fully featured addon for OpenCode that converts product intent into production-ready software through a structured AI-assisted development pipeline.

The addon takes a user from:

```text
PRD / feature idea / imported PRD document
→ atomic specifications
→ open questions
→ recorded decisions
→ technical architecture plan
→ re-planning if needed
→ atomic task graph
→ language-aware test strategy
→ TDD / BDD implementation
→ fuzz / property testing
→ ablation / mutation sensitivity checks
→ security and quality review
→ CI/CD handoff
→ release package
→ compact project handoff
```

The core product promise is:

> Give OpenCode a product requirement, a full PRD document, a bug report, or a refactor goal, and let HyperFlow drive the full engineering workflow with strict quality gates, minimal token waste, and human approval at critical checkpoints.

The addon should feel simple to use:

```text
/hf-init
/hf-load-prd ./docs/product-prd.md
/hf-spec Build X
/hf-bugfix Fix X
/hf-refactor Improve X without changing behavior
/hf-plan
/hf-replan
/hf-tasks
/hf-testmap
/hf-loop
/hf-verify
/hf-ship
/hf-handoff
```

Internally, the system uses agents, commands, skills, tools, plugins, state files, and quality gates to execute a rigorous spec-driven development process.

---

## 3. Problem statement

AI coding agents can generate code quickly, but they often fail in predictable ways:

1. They start coding before requirements are clear.
2. They lose track of product intent over long sessions.
3. They generate code without strong acceptance criteria.
4. They create tests after implementation, producing weak confirmation tests.
5. They skip edge cases, failure modes, and security boundaries.
6. They overuse tokens by repeatedly loading irrelevant files or long logs.
7. They lack a persistent workflow state across sessions.
8. They do not enforce quality gates before shipping.
9. They often lack language-aware test framework selection.
10. They rarely check whether tests would fail if critical behavior were removed.
11. They struggle to ingest a complete PRD document and break it into small, traceable, atomic specs.
12. They mix questions, decisions, assumptions, and requirements in large documents instead of maintaining granular, auditable artifacts.
13. They assume a stack even when the repository is empty or the technology direction has not yet been chosen.
14. They do not provide a clean re-planning path when the initial plan is unsatisfactory.
15. They treat bugfixes, refactors, and greenfield features as the same kind of work, even though they require different workflows.

Developers need a workflow layer on top of coding agents that turns AI from a code autocomplete tool into a disciplined software delivery system.

---

## 4. Product vision

OpenCode HyperFlow should become a repeatable AI software delivery framework where:

- The **PRD** is ingested as raw product intent.
- The **atomic specs** are the source of truth for behavior.
- The **questions folder** tracks unresolved ambiguity as independent items.
- The **decisions folder** records product, architecture, dependency, and implementation decisions as independent auditable artifacts.
- The **plan** explains how the specs will be implemented.
- The **planning-master** agent can generate, critique, and regenerate the plan until the user is satisfied.
- The **task graph** defines small, independently testable units of work.
- The **test strategy** is selected dynamically based on the actual project stack or user-declared stack.
- The **implementation loop** follows test-first development.
- The **bugfix loop** starts with a regression test.
- The **refactor loop** starts with characterization tests and behavior-preservation checks.
- The **verification loop** checks correctness, security, resilience, and spec compliance.
- The **handoff state** allows any future session to continue with minimal context.

The product should make AI-assisted development faster without degrading engineering discipline.

---

## 5. Goals

### 5.1 Product goals

1. Provide an end-to-end PRD-to-release workflow for OpenCode.
2. Support both freeform PRD input and full PRD document ingestion.
3. Break complete PRD documents into atomic specs, questions, decisions, constraints, risks, and task candidates.
4. Keep the user-facing command surface small and memorable.
5. Encode spec-driven development, TDD, BDD, fuzz testing, ablation testing, security review, and CI/CD preparation into a unified workflow.
6. Dynamically select testing tools based on project language, framework, and existing conventions.
7. Ask for the intended stack when no stack can be identified from the repository.
8. Ask dependency and framework clarification questions based on the specs and chosen stack.
9. Persist all important project state into `.hyperflow/` files and folders.
10. Store specs, questions, and decisions atomically as separate files.
11. Minimize token usage through context budgeting, summaries, diff-based reasoning, and failure-log compression.
12. Provide strong safety and approval gates for destructive or high-risk operations.
13. Support greenfield features, bugfixes, refactors, and existing codebase work through separate workflow commands.
14. Allow re-planning when the user is not satisfied with the current plan.
15. Make the workflow extensible through adapters, skills, and plugin modules.

### 5.2 Engineering goals

1. Ship as a minimal installer package.
2. Use OpenCode-native extension points wherever possible.
3. Avoid bundling heavy testing frameworks directly.
4. Prefer detection and adapter logic over hardcoded assumptions.
5. Maintain deterministic state files.
6. Keep tools small, inspectable, and composable.
7. Make the addon language-agnostic through adapters.
8. Make all generated artifacts version-controllable.
9. Keep spec/question/decision artifacts atomic and addressable.
10. Support stack discovery and stack prompting when discovery is impossible.

---

## 6. Non-goals

OpenCode HyperFlow will not attempt to:

1. Replace human product judgment.
2. Deploy to production automatically by default.
3. Install dependencies without user approval.
4. Modify protected branches without user approval.
5. Guarantee correctness of AI-generated code without tests and review.
6. Force one testing framework across all languages.
7. Bundle every possible testing library.
8. Become a full project management platform.
9. Become a hosted SaaS in the first version.
10. Store proprietary code or project state outside the repository by default.
11. Hide product or architecture decisions inside opaque conversation history.
12. Treat bugfixes and refactors as ordinary feature work when they require specialized workflows.

---

## 7. Target users and personas

### 7.1 Solo AI-augmented developer

**Profile:** A developer building products quickly with OpenCode.  
**Needs:** Speed, structure, tests, reduced cognitive load.  
**Pain points:** AI agents drift, forget context, skip tests, and produce fragile code.  
**Success condition:** Can go from feature idea or imported PRD to tested implementation in one guided flow.

### 7.2 Technical founder

**Profile:** Founder building MVPs and internal tools.  
**Needs:** Fast iteration without technical debt explosion.  
**Pain points:** Too much manual planning and QA overhead.  
**Success condition:** Can load a full PRD document and have HyperFlow split it into specs, questions, decisions, plans, tasks, and tests.

### 7.3 Senior engineer / architect

**Profile:** Experienced engineer supervising AI-generated work.  
**Needs:** Control, reviewability, minimal diffs, traceability.  
**Pain points:** AI code lacks design rationale and quality gates.  
**Success condition:** Can approve specs and plans, request re-planning, then let agents execute bounded tasks.

### 7.4 Internal platform team

**Profile:** Team standardizing AI coding workflows across a company.  
**Needs:** Repeatable process, policy enforcement, CI integration, safety gates.  
**Pain points:** Teams use AI inconsistently and produce unreviewable output.  
**Success condition:** Can distribute HyperFlow as a standard addon with shared templates and rules.

### 7.5 AI coding workflow researcher

**Profile:** Developer experimenting with agent orchestration.  
**Needs:** Extensible framework, metrics, state machine, adapters.  
**Pain points:** Existing agents are monolithic or hard to evaluate.  
**Success condition:** Can modify agents, commands, skills, quality gates, and evaluation loops.

---

## 8. User journeys

### 8.1 Greenfield feature journey

1. User initializes HyperFlow with `/hf-init`.
2. HyperFlow attempts to detect stack.
3. If no stack is identifiable, HyperFlow asks for the intended main stack:
   - language
   - framework
   - runtime
   - package manager
   - database
   - deployment target
   - frontend/backend split
4. User provides stack direction.
5. HyperFlow records stack decisions atomically in `.hyperflow/decisions/`.
6. User provides a feature idea with `/hf-spec Build a multi-tenant project dashboard`.
7. HyperFlow writes atomic specs.
8. HyperFlow asks only blocking clarification questions.
9. User approves the specs.
10. User runs `/hf-plan`.
11. The `planning-master` agent generates architecture, data model, contracts, and risks.
12. If unsatisfied, user runs `/hf-replan` with feedback.
13. HyperFlow regenerates the plan and records a plan decision.
14. User approves the plan.
15. User runs `/hf-tasks`.
16. HyperFlow generates an atomic task graph.
17. User runs `/hf-testmap`.
18. HyperFlow detects or confirms stack and selects test libraries.
19. User runs `/hf-loop`.
20. HyperFlow implements tasks with tests first.
21. User runs `/hf-verify`.
22. HyperFlow runs lint, typecheck, tests, fuzz, ablation, security review, and spec drift checks.
23. User runs `/hf-ship`.
24. HyperFlow generates CI/CD and release artifacts.
25. User runs `/hf-handoff`.
26. HyperFlow writes a compact continuation summary.

### 8.2 Complete PRD document ingestion journey

1. User writes or obtains a complete PRD document.
2. User places the PRD in the repository, for example:

```text
docs/product-prd.md
```

3. User runs:

```text
/hf-load-prd docs/product-prd.md
```

4. HyperFlow reads the PRD document.
5. HyperFlow extracts product goals, users, requirements, non-goals, constraints, assumptions, risks, acceptance criteria, and open ambiguities.
6. HyperFlow breaks the PRD into atomic spec files under `.hyperflow/specs/`.
7. HyperFlow writes each unresolved ambiguity as a separate question under `.hyperflow/questions/`.
8. HyperFlow writes each extracted or inferred decision as a separate file under `.hyperflow/decisions/`.
9. HyperFlow creates a PRD index mapping source document sections to generated atomic specs.
10. HyperFlow identifies missing stack information.
11. If no stack is identifiable from the repository or PRD, HyperFlow asks for the main stack.
12. After stack selection, HyperFlow asks dependency and architecture clarification questions based on the specs.
13. User answers questions.
14. HyperFlow updates atomic decisions and marks related questions as resolved.
15. User runs `/hf-plan`.
16. The `planning-master` agent generates a technical plan from the atomic specs.
17. User may run `/hf-replan` until satisfied.
18. The rest of the workflow continues through `/hf-tasks`, `/hf-testmap`, `/hf-loop`, `/hf-verify`, and `/hf-ship`.

User story:

```text
As a developer with a complete PRD document,
I want to point HyperFlow to the document,
so that it can break the PRD into atomic specs, questions, decisions, constraints, and implementation details without me manually rewriting the PRD into agent prompts.
```

Acceptance criteria:

```text
Given a PRD document path,
when the user runs /hf-load-prd,
then HyperFlow reads the document and generates atomic spec files.

Given the PRD contains ambiguous requirements,
when /hf-load-prd completes,
then each ambiguity is saved as a separate question file.

Given the PRD contains explicit technology decisions,
when /hf-load-prd completes,
then each decision is saved as a separate decision file.

Given the repository has no detectable stack,
when /hf-load-prd completes,
then HyperFlow asks the user for language, frameworks, runtime, database, and relevant dependencies.
```

### 8.3 Existing codebase journey

1. User runs `/hf-init` in an existing repository.
2. HyperFlow detects framework, package manager, test runner, linting, typechecking, CI, and project conventions.
3. User submits a feature request through `/hf-spec` or imports a PRD through `/hf-load-prd`.
4. HyperFlow writes atomic specs constrained by existing architecture.
5. HyperFlow uses the repository’s existing test framework.
6. HyperFlow generates minimal tasks designed to touch as few files as possible.
7. HyperFlow implements one task at a time.
8. HyperFlow uses targeted tests and diff-based context.
9. HyperFlow flags areas where existing architecture blocks clean implementation.
10. HyperFlow generates review and migration notes.

### 8.4 Bugfix journey

1. User runs `/hf-bugfix Invalid tenant users can see projects`.
2. HyperFlow converts the bug report into expected behavior and regression criteria.
3. HyperFlow creates atomic bug specs under `.hyperflow/specs/`.
4. HyperFlow records reproduction questions under `.hyperflow/questions/` if needed.
5. HyperFlow generates a failing regression test before patching code.
6. HyperFlow patches the smallest relevant code path.
7. HyperFlow runs the regression test.
8. HyperFlow runs related tests.
9. HyperFlow runs ablation by temporarily removing tenant enforcement and confirming the test fails.
10. HyperFlow updates quality report and handoff.

User story:

```text
As a developer fixing a bug,
I want HyperFlow to create a regression-first workflow,
so that the bug cannot reappear silently after the fix.
```

Acceptance criteria:

```text
Given a bug report,
when /hf-bugfix is run,
then HyperFlow creates a regression spec and a failing regression test before implementation.

Given the fix is implemented,
when ablation disables the repaired behavior,
then the regression test must fail.
```

### 8.5 Refactor journey

1. User runs `/hf-refactor Refactor auth module without changing behavior`.
2. HyperFlow marks the work as behavior-preserving.
3. HyperFlow creates atomic refactor specs under `.hyperflow/specs/`.
4. HyperFlow generates characterization tests if coverage is insufficient.
5. HyperFlow creates refactor tasks.
6. HyperFlow applies minimal diffs.
7. HyperFlow verifies behavior through existing and generated tests.
8. HyperFlow runs spec drift and behavior drift checks.
9. HyperFlow reports any behavior changes.

User story:

```text
As a developer refactoring existing code,
I want HyperFlow to preserve behavior and verify equivalence,
so that internal design improves without accidental product changes.
```

Acceptance criteria:

```text
Given a refactor request,
when /hf-refactor is run,
then HyperFlow creates or verifies characterization tests before changing code.

Given refactor implementation completes,
when /hf-verify is run,
then behavior drift must be zero unless explicitly approved.
```

### 8.6 Re-planning journey

1. User runs `/hf-plan`.
2. `planning-master` generates a technical plan.
3. User is not satisfied with the approach.
4. User runs:

```text
/hf-replan Prefer FastAPI instead of Node, avoid GraphQL, use PostgreSQL and Redis
```

5. HyperFlow records the re-planning feedback as an atomic decision.
6. `planning-master` regenerates the plan.
7. HyperFlow preserves previous plan versions for audit.
8. User approves the new plan.
9. Workflow continues to task generation.

User story:

```text
As an architect reviewing an AI-generated plan,
I want to re-plan with specific feedback,
so that the final technical plan reflects my engineering judgment before implementation begins.
```

Acceptance criteria:

```text
Given an existing plan,
when /hf-replan is run with feedback,
then HyperFlow creates a new plan version and records the feedback as a decision.

Given multiple plan versions exist,
when /hf-status is run,
then HyperFlow shows the active plan version.
```

### 8.7 Release preparation journey

1. User runs `/hf-verify`.
2. HyperFlow confirms quality gates.
3. User runs `/hf-ship`.
4. HyperFlow generates CI config, release notes, migration checklist, rollback notes, and observability checklist.
5. HyperFlow refuses production deployment unless explicitly allowed.

---

## 9. Product architecture overview

HyperFlow is composed of five major layers:

```text
User command layer
→ Agent orchestration layer
→ Skill reasoning layer
→ Tool execution layer
→ Persistent state/artifact layer
```

### 9.1 User command layer

The command layer exposes slash commands under `.opencode/commands`.

Primary commands:

```text
/hf-init
/hf-load-prd
/hf-spec
/hf-bugfix
/hf-refactor
/hf-clarify
/hf-plan
/hf-replan
/hf-tasks
/hf-testmap
/hf-implement
/hf-next
/hf-loop
/hf-verify
/hf-fuzz
/hf-ablate
/hf-review
/hf-ship
/hf-status
/hf-handoff
/hf-reset
```

### 9.2 Agent orchestration layer

Agents specialize by workflow phase and responsibility.

Primary agents:

```text
hyper-conductor
spec-architect
planning-master
build-engineer
review-sentinel
```

Subagents:

```text
prd-ingestor
product-interviewer
task-slicer
test-strategist
bdd-writer
fuzz-smith
ablation-analyst
security-auditor
release-guardian
docs-librarian
context-steward
```

### 9.3 Skill reasoning layer

Skills are reusable instruction modules loaded on demand.

Examples:

```text
prd-normalizer
prd-atomizer
acceptance-criteria-writer
test-library-selector
tdd-red-green-refactor
regression-test-writer
characterization-test-writer
fuzz-harness-writer
secure-code-review
context-budgeter
handoff-writer
```

### 9.4 Tool execution layer

Tools perform deterministic operations:

```text
hf_detect_stack
hf_prompt_for_stack
hf_ingest_prd
hf_atomize_prd
hf_select_tests
hf_run_tests
hf_run_fuzz
hf_run_ablation
hf_score_quality
hf_handoff
```

### 9.5 Persistent state layer

All important workflow state is saved under `.hyperflow/`.

Key artifacts:

```text
.hyperflow/state.json
.hyperflow/prd/
.hyperflow/specs/
.hyperflow/questions/
.hyperflow/decisions/
.hyperflow/plans/
.hyperflow/active-plan.md
.hyperflow/tasks.json
.hyperflow/test-map.json
.hyperflow/quality-report.json
.hyperflow/handoff.md
```

---

## 10. Required installed file structure

> **Superseded in part by design decision D-D.** The shipped installer writes the sixteen
> agent files and the `.hyperflow/` tree, and nothing else. Commands and skills are packaged
> with the plugin and registered by it, because the OpenCode 2 host command API has no prompt
> field: a command body cannot be installed as a file the host will read, so it is delivered
> from packaged content instead. The `commands/` and `skills/` trees below describe the
> intended asset set, not the installed layout. See `docs/inventory.md` for what is installed.

```text
.opencode/
  agents/
    hyper-conductor.md
    spec-architect.md
    prd-ingestor.md
    product-interviewer.md
    planning-master.md
    task-slicer.md
    test-strategist.md
    bdd-writer.md
    fuzz-smith.md
    ablation-analyst.md
    build-engineer.md
    review-sentinel.md
    security-auditor.md
    release-guardian.md
    docs-librarian.md
    context-steward.md

  commands/
    hf-init.md
    hf-load-prd.md
    hf-spec.md
    hf-bugfix.md
    hf-refactor.md
    hf-clarify.md
    hf-plan.md
    hf-replan.md
    hf-tasks.md
    hf-testmap.md
    hf-implement.md
    hf-next.md
    hf-loop.md
    hf-verify.md
    hf-fuzz.md
    hf-ablate.md
    hf-review.md
    hf-ship.md
    hf-status.md
    hf-handoff.md
    hf-reset.md

  skills/
    prd-normalizer/SKILL.md
    prd-atomizer/SKILL.md
    requirements-interviewer/SKILL.md
    acceptance-criteria-writer/SKILL.md
    edge-case-enumerator/SKILL.md
    ears-spec-writer/SKILL.md
    gherkin-writer/SKILL.md
    stack-questionnaire/SKILL.md
    dependency-questionnaire/SKILL.md
    architecture-planner/SKILL.md
    replanning-strategist/SKILL.md
    dependency-mapper/SKILL.md
    api-contract-designer/SKILL.md
    data-model-designer/SKILL.md
    task-dag-builder/SKILL.md
    test-library-selector/SKILL.md
    aat-test-writer/SKILL.md
    bdd-test-writer/SKILL.md
    regression-test-writer/SKILL.md
    characterization-test-writer/SKILL.md
    fixture-factory/SKILL.md
    property-test-generator/SKILL.md
    fuzz-harness-writer/SKILL.md
    ablation-test-planner/SKILL.md
    mutation-sensitivity-checker/SKILL.md
    tdd-red-green-refactor/SKILL.md
    minimal-diff-editor/SKILL.md
    secure-code-review/SKILL.md
    observability-planner/SKILL.md
    ci-gate-designer/SKILL.md
    release-checklist-writer/SKILL.md
    context-budgeter/SKILL.md
    failure-log-compressor/SKILL.md
    handoff-writer/SKILL.md

  tools/
    hf_detect_stack.ts
    hf_prompt_for_stack.ts
    hf_detect_project_conventions.ts
    hf_read_state.ts
    hf_write_state.ts
    hf_ingest_prd.ts
    hf_atomize_prd.ts
    hf_write_atomic_spec.ts
    hf_write_atomic_question.ts
    hf_write_atomic_decision.ts
    hf_resolve_question.ts
    hf_validate_specs.ts
    hf_write_plan.ts
    hf_validate_plan.ts
    hf_activate_plan.ts
    hf_write_tasks.ts
    hf_next_task.ts
    hf_update_task.ts
    hf_select_tests.ts
    hf_generate_test_command.ts
    hf_run_lint.ts
    hf_run_typecheck.ts
    hf_run_tests.ts
    hf_run_coverage.ts
    hf_parse_failures.ts
    hf_run_bdd.ts
    hf_run_fuzz.ts
    hf_run_ablation.ts
    hf_score_quality.ts
    hf_detect_spec_drift.ts
    hf_detect_behavior_drift.ts
    hf_generate_ci.ts
    hf_generate_release_notes.ts
    hf_compact_context.ts
    hf_handoff.ts
    hf_doctor.ts

  plugins/
    hyperflow-core.ts
    hyperflow-router.ts
    hyperflow-context.ts
    hyperflow-permissions.ts
    hyperflow-checkpoints.ts
    hyperflow-telemetry.ts

.hyperflow/
  state.json
  prd/
    source.md
    index.json
    extracted-summary.md
  specs/
    SPEC-0001.md
    SPEC-0002.md
  questions/
    Q-0001.md
    Q-0002.md
  decisions/
    DEC-0001.md
    DEC-0002.md
  plans/
    PLAN-0001.md
    PLAN-0002.md
  active-plan.md
  architecture/
    ARCH-0001.md
  contracts/
    openapi.yaml
    graphql.schema
    protobuf/
  tasks.json
  task-dag.mmd
  test-map.json
  quality-gates.json
  quality-report.json
  verification/
    unit.log
    integration.log
    bdd.log
    fuzz.log
    ablation.log
    coverage.json
    review.md
    security-review.md
  ci/
    github-actions.yml
    gitlab-ci.yml
  release.md
  rollback.md
  handoff.md
```

---

## 11. Agents: detailed requirements

### 11.1 `hyper-conductor`

**Type:** Primary agent  
**Purpose:** Main orchestration agent.

Responsibilities:

1. Read `.hyperflow/state.json` before taking action.
2. Determine the current workflow phase.
3. Route work to the correct primary agent or subagent.
4. Enforce phase order.
5. Enforce checkpoints.
6. Prevent skipping required quality gates.
7. Keep context minimal.
8. Update state after each phase.
9. Stop on blockers.
10. Recommend the next command.
11. Detect when stack is missing and trigger stack discovery.
12. Ensure specs, questions, and decisions are stored atomically.

Must not:

1. Implement code directly unless delegated mode requires it.
2. Skip spec or plan approval.
3. Install dependencies without approval.
4. Deploy to production by default.

Acceptance criteria:

- Given a fresh project, when `/hf-init` is run, then `hyper-conductor` initializes state and recommends `/hf-spec` or `/hf-load-prd`.
- Given no identifiable stack, when `/hf-init` or `/hf-load-prd` runs, then `hyper-conductor` asks for language, frameworks, runtime, database, and deployment assumptions.
- Given incomplete specs, when `/hf-loop` is run, then `hyper-conductor` routes to clarification instead of implementation.
- Given failing quality gates, when `/hf-ship` is attempted, then `hyper-conductor` blocks ship readiness.

---

### 11.2 `spec-architect`

**Type:** Primary or subagent  
**Purpose:** Convert product intent into atomic structured specs.

Responsibilities:

1. Normalize product requests.
2. Extract actors, user goals, constraints, non-goals, and success criteria.
3. Generate user journeys.
4. Generate acceptance criteria.
5. Generate edge cases.
6. Generate open questions.
7. Write atomic spec files under `.hyperflow/specs/`.
8. Write atomic question files under `.hyperflow/questions/`.
9. Write atomic decision files under `.hyperflow/decisions/` when product decisions are explicit.
10. Avoid implementation details during spec phase.

Acceptance criteria:

- Given a vague feature request, when `/hf-spec` is run, then the output includes atomic specs covering goals, users, functional requirements, non-functional requirements, non-goals, acceptance criteria, and edge cases.
- Given missing information that blocks correctness, when `/hf-spec` is run, then the agent creates atomic question files instead of guessing.

---

### 11.3 `prd-ingestor`

**Type:** Subagent  
**Purpose:** Load and atomize complete PRD documents.

Responsibilities:

1. Read a PRD file path provided by the user.
2. Preserve the raw PRD in `.hyperflow/prd/source.md`.
3. Create `.hyperflow/prd/index.json` mapping PRD sections to generated artifacts.
4. Extract product requirements.
5. Extract non-goals.
6. Extract constraints.
7. Extract assumptions.
8. Extract risks.
9. Extract explicit decisions.
10. Extract open questions.
11. Create atomic spec/question/decision files.
12. Trigger stack discovery if stack is missing.

Acceptance criteria:

- Given `/hf-load-prd docs/product-prd.md`, when the document exists, then HyperFlow creates atomic specs, questions, decisions, and a PRD index.
- Given the PRD references implementation dependencies but the repository has no stack, then HyperFlow asks stack and dependency clarification questions.

---

### 11.4 `product-interviewer`

**Type:** Subagent  
**Purpose:** Ask blocking clarification questions.

Responsibilities:

1. Identify missing product decisions.
2. Ask only questions that materially affect implementation or acceptance tests.
3. Limit the number of questions per round.
4. Record answers into atomic files under `.hyperflow/decisions/`.
5. Mark related question files as resolved.

Acceptance criteria:

- Given incomplete requirements, when invoked, then it asks targeted questions with rationale.
- Given reasonable defaults, when invoked, then it does not over-question.

---

### 11.5 `planning-master`

**Type:** Primary agent  
**Purpose:** Generate, critique, revise, and activate technical plans.

Responsibilities:

1. Read atomic specs from `.hyperflow/specs/`.
2. Read resolved decisions from `.hyperflow/decisions/`.
3. Detect stack and conventions.
4. If stack is missing, ask for stack before planning.
5. Generate module boundaries.
6. Generate data model.
7. Generate API contracts where applicable.
8. Identify risks.
9. Identify required migrations.
10. Identify testing implications.
11. Generate plan versions under `.hyperflow/plans/`.
12. Activate selected plan as `.hyperflow/active-plan.md`.
13. Re-plan when the user is not satisfied.
14. Record re-planning feedback as decisions.

Acceptance criteria:

- Given confirmed specs, when `/hf-plan` is run, then `planning-master` creates a plan that maps every major spec to technical components.
- Given user feedback, when `/hf-replan` is run, then `planning-master` creates a new plan version without overwriting previous versions.
- Given multiple plan versions, when `/hf-status` is run, then the active plan is shown.
- Given no identifiable stack, when `/hf-plan` is run, then `planning-master` asks stack questions before generating the plan.

---

### 11.6 `task-slicer`

**Type:** Subagent  
**Purpose:** Generate atomic task graph.

Responsibilities:

1. Convert active plan into small tasks.
2. Attach dependencies.
3. Attach related spec IDs.
4. Attach acceptance criteria.
5. Attach test expectations.
6. Mark risk level.
7. Mark parallelizable tasks.
8. Write `.hyperflow/tasks.json`.

Acceptance criteria:

- Given an active technical plan, when `/hf-tasks` is run, then every task is testable and independently reviewable.
- Given a task graph, when inspected, then dependencies are explicit and no impossible tasks are scheduled first.

---

### 11.7 `test-strategist`

**Type:** Subagent  
**Purpose:** Select and configure test strategy.

Responsibilities:

1. Detect language and framework.
2. If detection fails, ask user for language and framework.
3. Detect existing test dependencies.
4. Prefer existing test framework.
5. Select unit, integration, BDD, property/fuzz, coverage, lint, and typecheck commands.
6. Ask dependency questions based on specs and stack.
7. Write `.hyperflow/test-map.json`.
8. Write `.hyperflow/quality-gates.json`.

Acceptance criteria:

- Given a TypeScript Vite project with Vitest, when `/hf-testmap` is run, then HyperFlow selects Vitest instead of Jest.
- Given a Python project with pytest, when `/hf-testmap` is run, then HyperFlow selects pytest and Hypothesis for property tests.
- Given a Go project, when `/hf-testmap` is run, then HyperFlow prefers native `go test` and native fuzzing if available.
- Given no detectable stack, when `/hf-testmap` is run, then HyperFlow asks for stack first.

---

### 11.8 `bdd-writer`

**Type:** Subagent  
**Purpose:** Generate behavior tests.

Responsibilities:

1. Write Gherkin scenarios for user-observable flows.
2. Generate step definition guidance.
3. Avoid BDD for purely internal logic.
4. Map BDD scenarios to acceptance criteria and spec IDs.

Acceptance criteria:

- Given user-facing acceptance criteria, when BDD generation is requested, then scenarios use Given/When/Then and remain implementation-agnostic.

---

### 11.9 `fuzz-smith`

**Type:** Subagent  
**Purpose:** Generate fuzz and property tests.

Responsibilities:

1. Identify fuzzable input surfaces.
2. Generate property tests.
3. Generate fuzz harnesses.
4. Run bounded fuzz smoke tests.
5. Compress fuzz failure output.

Acceptance criteria:

- Given a validator, parser, serializer, or API input handler, when fuzz tests are generated, then invalid and boundary inputs are tested.
- Given `/hf-fuzz smoke`, when run, then fuzz testing completes within configured time limits.

---

### 11.10 `ablation-analyst`

**Type:** Subagent  
**Purpose:** Verify test sensitivity by removing or disabling behavior.

Responsibilities:

1. Select critical behavior.
2. Apply temporary ablation patch.
3. Run targeted tests.
4. Confirm tests fail as expected.
5. Restore original code.
6. Report test sensitivity.

Acceptance criteria:

- Given an authorization check, when ablation disables it, then tests should fail.
- Given ablation completes, then the original source code is restored.

---

### 11.11 `build-engineer`

**Type:** Primary agent  
**Purpose:** Implement tasks through TDD/BDD.

Responsibilities:

1. Select next unblocked task.
2. Read relevant atomic specs and active plan sections.
3. Write failing tests first.
4. Confirm expected failure.
5. Implement minimal code.
6. Run targeted tests.
7. Run related tests.
8. Refactor only after tests pass.
9. Update task state.
10. Keep diffs minimal.

Acceptance criteria:

- Given a task, when `/hf-implement` runs, then tests are generated before implementation unless the task is scaffolding-only.
- Given failing tests, when repair is possible, then the agent repairs the smallest cause and reruns tests.
- Given three failed repair attempts, then the task is marked blocked with a compressed failure summary.

---

### 11.12 `review-sentinel`

**Type:** Primary or subagent  
**Purpose:** Independent quality reviewer.

Responsibilities:

1. Compare implementation to atomic specs.
2. Detect spec drift.
3. Detect behavior drift for refactors.
4. Review test quality.
5. Review maintainability.
6. Review security-sensitive paths.
7. Score quality.
8. Write `.hyperflow/verification/review.md`.

Acceptance criteria:

- Given completed tasks, when `/hf-review` runs, then the output identifies missing tests, overscoped behavior, security risks, and spec mismatches.
- Given a refactor, when `/hf-review` runs, then it verifies behavior preservation.
- Given no issues, when `/hf-review` runs, then it produces a concise pass report with evidence.

---

### 11.13 `security-auditor`

**Type:** Subagent  
**Purpose:** Security review.

Responsibilities:

1. Check authentication and authorization.
2. Check input validation.
3. Check injection risks.
4. Check secret leakage.
5. Check unsafe logging.
6. Check dependency risks.
7. Check file system and network boundaries.
8. Write `.hyperflow/verification/security-review.md`.

Acceptance criteria:

- Given code touching auth, payment, tenant isolation, or file handling, when review runs, then security review is mandatory.

---

### 11.14 `release-guardian`

**Type:** Subagent  
**Purpose:** Prepare release artifacts.

Responsibilities:

1. Confirm quality gates.
2. Generate CI configuration.
3. Generate release notes.
4. Generate rollback checklist.
5. Generate migration checklist.
6. Generate observability checklist.

Acceptance criteria:

- Given passing verification, when `/hf-ship` runs, then release artifacts are generated.
- Given failing required gates, when `/hf-ship` runs, then ship readiness is blocked.

---

### 11.15 `docs-librarian`

**Type:** Subagent  
**Purpose:** Retrieve relevant docs with minimal token usage.

Responsibilities:

1. Read local README and docs.
2. Inspect framework conventions.
3. Fetch external docs only when needed.
4. Summarize docs into compact notes.

Acceptance criteria:

- Given missing framework knowledge, when invoked, then it retrieves only relevant documentation and summarizes it.

---

### 11.16 `context-steward`

**Type:** Hidden/subagent  
**Purpose:** Maintain compact project memory.

Responsibilities:

1. Summarize completed work.
2. Compress logs.
3. Update `.hyperflow/handoff.md`.
4. Maintain context packs.
5. Keep future prompts small.
6. Index atomic specs, questions, decisions, and active plan.

Acceptance criteria:

- Given a completed task, when state is updated, then handoff includes the task result, changed files, test status, related spec IDs, and next action.

---

## 12. Commands: detailed requirements

### 12.1 `/hf-init`

Purpose: Initialize HyperFlow in the repository.

Inputs:

```text
Optional flags:
--force
--minimal
```

Actions:

1. Create `.hyperflow/` if missing.
2. Create `.hyperflow/state.json`.
3. Create atomic folders:
   - `.hyperflow/prd/`
   - `.hyperflow/specs/`
   - `.hyperflow/questions/`
   - `.hyperflow/decisions/`
   - `.hyperflow/plans/`
4. Detect stack.
5. If no stack is identifiable, ask for main stack.
6. Detect project conventions if code exists.
7. Create default quality gates.
8. Register plugin files.
9. Run doctor checks.

Outputs:

```text
.hyperflow/state.json
.hyperflow/quality-gates.json
.hyperflow/handoff.md
.hyperflow/specs/
.hyperflow/questions/
.hyperflow/decisions/
.hyperflow/plans/
```

Acceptance criteria:

- Running `/hf-init` in a repository creates all required state files and folders.
- Running `/hf-init` twice is idempotent.
- The command does not overwrite existing HyperFlow artifacts without approval.
- If no stack is detectable, the command asks the user for stack direction.

---

### 12.2 `/hf-load-prd <path>`

Purpose: Load a complete PRD document and break it into atomic workflow artifacts.

Inputs:

```text
Path to markdown, text, or supported PRD document.
```

Actions:

1. Read the PRD document.
2. Save raw source to `.hyperflow/prd/source.md`.
3. Create `.hyperflow/prd/index.json`.
4. Extract product goals.
5. Extract users and personas.
6. Extract requirements.
7. Extract acceptance criteria.
8. Extract non-goals.
9. Extract constraints.
10. Extract risks.
11. Extract assumptions.
12. Extract explicit decisions.
13. Extract open questions.
14. Write atomic specs to `.hyperflow/specs/`.
15. Write atomic questions to `.hyperflow/questions/`.
16. Write atomic decisions to `.hyperflow/decisions/`.
17. Detect stack.
18. If no stack is identifiable, ask for main stack.
19. Ask dependency clarification questions based on specs and stack.
20. Update state.

Outputs:

```text
.hyperflow/prd/source.md
.hyperflow/prd/index.json
.hyperflow/specs/SPEC-*.md
.hyperflow/questions/Q-*.md
.hyperflow/decisions/DEC-*.md
```

Acceptance criteria:

- Given a valid PRD path, HyperFlow creates atomic specs.
- Given ambiguous PRD sections, HyperFlow creates atomic questions.
- Given explicit PRD decisions, HyperFlow creates atomic decisions.
- Given no detectable stack, HyperFlow asks for language, framework, runtime, database, and deployment target.

---

### 12.3 `/hf-spec <prd>`

Purpose: Convert freeform product intent into atomic specs.

Inputs:

```text
Freeform product description.
```

Actions:

1. Save raw PRD snippet under `.hyperflow/prd/`.
2. Normalize PRD.
3. Generate clarification questions if needed.
4. Generate atomic specs.
5. Generate acceptance criteria.
6. Generate edge cases.
7. Update state.

Outputs:

```text
.hyperflow/specs/SPEC-*.md
.hyperflow/questions/Q-*.md
.hyperflow/decisions/DEC-*.md
```

Acceptance criteria:

- Atomic specs include problem, users, goals, requirements, non-goals, constraints, acceptance criteria, and edge cases.
- Open questions are stored separately from confirmed requirements.
- No code is modified.

---

### 12.4 `/hf-bugfix <bug-report>`

Purpose: Start a regression-first bugfix workflow.

Inputs:

```text
Bug report, failing behavior, reproduction notes, or issue description.
```

Actions:

1. Convert bug report into expected behavior.
2. Create atomic bug specs.
3. Create reproduction questions if needed.
4. Generate regression test expectations.
5. Identify likely affected files.
6. Update task graph with bugfix task.
7. Require failing regression test before implementation.

Outputs:

```text
.hyperflow/specs/SPEC-BUG-*.md
.hyperflow/questions/Q-*.md
.hyperflow/tasks.json
```

Acceptance criteria:

- Bugfix workflow generates a regression test before patching.
- Bugfix task links to the bug spec.
- Ablation must confirm tests catch the repaired behavior.

---

### 12.5 `/hf-refactor <goal>`

Purpose: Start a behavior-preserving refactor workflow.

Inputs:

```text
Refactor goal, target module, constraints, and non-goals.
```

Actions:

1. Create atomic refactor specs.
2. Mark behavior change as forbidden unless approved.
3. Check existing test coverage.
4. Generate characterization tests if needed.
5. Create refactor task graph.
6. Apply minimal diffs.
7. Run behavior drift detection.

Outputs:

```text
.hyperflow/specs/SPEC-REFACTOR-*.md
.hyperflow/tasks.json
.hyperflow/verification/behavior-drift.md
```

Acceptance criteria:

- Refactor workflow creates or confirms characterization tests before code changes.
- Behavior drift must be zero unless explicitly approved.

---

### 12.6 `/hf-clarify`

Purpose: Resolve open spec, stack, dependency, or architecture questions.

Actions:

1. Read unresolved files in `.hyperflow/questions/`.
2. Ask remaining blocking questions.
3. Record answers as atomic decisions in `.hyperflow/decisions/`.
4. Mark related questions as resolved.
5. Update affected specs if needed.

Acceptance criteria:

- Resolved questions are marked answered.
- Decisions are atomic and traceable.
- Affected specs reference the new decision ID.

---

### 12.7 `/hf-plan`

Purpose: Generate technical plan through `planning-master`.

Actions:

1. Read atomic specs.
2. Read atomic decisions.
3. Detect stack.
4. If no stack is identifiable, ask stack questions.
5. Generate architecture.
6. Generate data model.
7. Generate API contracts.
8. Generate risk register.
9. Create new plan version.
10. Activate plan if user approves.

Outputs:

```text
.hyperflow/plans/PLAN-*.md
.hyperflow/active-plan.md
.hyperflow/architecture/ARCH-*.md
.hyperflow/contracts/*
```

Acceptance criteria:

- Plan maps to atomic specs.
- Plan respects selected or detected stack.
- Plan lists risks and assumptions.
- Plan identifies test strategy implications.

---

### 12.8 `/hf-replan <feedback>`

Purpose: Regenerate the plan when the user is not satisfied.

Inputs:

```text
User feedback, constraints, stack changes, architecture preferences, rejected approach, or optimization target.
```

Actions:

1. Save feedback as atomic decision.
2. Read current active plan.
3. Generate new plan version.
4. Compare old and new plan.
5. Ask user whether to activate new plan.
6. Update `.hyperflow/active-plan.md` if approved.

Outputs:

```text
.hyperflow/decisions/DEC-*.md
.hyperflow/plans/PLAN-*.md
.hyperflow/active-plan.md
```

Acceptance criteria:

- Previous plans are preserved.
- Re-planning feedback is stored as a decision.
- New plan version clearly explains what changed.

---

### 12.9 `/hf-tasks`

Purpose: Generate atomic task graph.

Actions:

1. Read atomic specs and active plan.
2. Create tasks.
3. Attach related spec IDs.
4. Attach acceptance criteria.
5. Attach dependencies.
6. Attach expected test types.
7. Write task graph.

Outputs:

```text
.hyperflow/tasks.json
.hyperflow/task-dag.mmd
```

Acceptance criteria:

- Every atomic spec maps to at least one task or explicit non-implementation note.
- Every task has a done condition.
- Every implementation task has test expectations.
- Tasks are dependency-aware.

---

### 12.10 `/hf-testmap`

Purpose: Select language-aware test stack.

Actions:

1. Detect project language and framework.
2. If stack cannot be detected, ask user for main stack.
3. Detect existing test dependencies.
4. Select unit, integration, BDD, property/fuzz, coverage, lint, and typecheck tools.
5. Ask dependency questions based on specs.
6. Generate commands.
7. Identify missing dependencies.
8. Ask before installation.

Outputs:

```text
.hyperflow/test-map.json
.hyperflow/quality-gates.json
.hyperflow/questions/Q-*.md if dependency choices are unresolved
```

Acceptance criteria:

- Existing test conventions are preferred.
- Missing dependencies are listed but not installed without approval.
- Test commands are executable or marked as requiring setup.

---

### 12.11 `/hf-implement [task-id]`

Purpose: Implement one task.

Actions:

1. Resolve task.
2. Load related atomic specs.
3. Generate test first.
4. Run targeted test and confirm failure.
5. Implement minimal code.
6. Run targeted test and confirm pass.
7. Run related tests.
8. Update task status.
9. Update handoff.

Acceptance criteria:

- Implementation starts with test generation unless task is explicitly exempt.
- Test failure is confirmed before implementation.
- Task status is updated.
- Diffs are minimal.

---

### 12.12 `/hf-next`

Purpose: Implement next unblocked task.

Equivalent to:

```text
/hf-implement next
```

Acceptance criteria:

- Selects task according to priority, dependencies, risk, and testability.

---

### 12.13 `/hf-loop`

Purpose: Continue workflow until next checkpoint or blocker.

Actions:

1. Read state.
2. Determine next legal action.
3. Execute phase-specific workflow.
4. Stop at checkpoint, blocker, destructive action, dependency installation, re-planning need, or repair limit.

Acceptance criteria:

- Does not skip approvals.
- Does not continue after repeated failures without reporting blocker.
- Updates handoff after each major step.

---

### 12.14 `/hf-verify`

Purpose: Run full quality gates.

Actions:

1. Run lint.
2. Run typecheck.
3. Run unit tests.
4. Run integration tests.
5. Run BDD tests if configured.
6. Run coverage.
7. Run fuzz/property smoke tests.
8. Run ablation checks.
9. Run security review.
10. Run spec drift detection.
11. Run behavior drift detection for refactors.
12. Write quality report.

Outputs:

```text
.hyperflow/quality-report.json
.hyperflow/verification/*
```

Acceptance criteria:

- Required gates are marked pass/fail.
- Logs are saved to disk.
- User-facing output is compressed and actionable.

---

### 12.15 `/hf-fuzz [mode]`

Purpose: Run fuzz/property testing.

Modes:

```text
smoke
targeted
deep
```

Acceptance criteria:

- Smoke mode is bounded and fast.
- Deep mode requires explicit approval.
- Fuzz failures are reproducible where possible.

---

### 12.16 `/hf-ablate [target]`

Purpose: Run ablation/mutation checks.

Actions:

1. Select critical behavior.
2. Apply temporary mutation or removal.
3. Run targeted tests.
4. Confirm tests fail as expected.
5. Restore code.
6. Report sensitivity.

Acceptance criteria:

- Code is restored after ablation.
- Tests must fail when critical behavior is removed.
- If tests pass after ablation, quality report marks weak test sensitivity.

---

### 12.17 `/hf-review`

Purpose: Run independent review.

Checks:

1. Spec compliance.
2. Test quality.
3. Security.
4. Maintainability.
5. Architecture consistency.
6. Overengineering.
7. Missing edge cases.
8. Behavior drift for refactors.
9. Regression quality for bugfixes.

Acceptance criteria:

- Review is read-only by default.
- Output is written to `.hyperflow/verification/review.md`.

---

### 12.18 `/hf-ship`

Purpose: Prepare release artifacts.

Actions:

1. Confirm quality gates.
2. Generate CI config.
3. Generate release notes.
4. Generate rollback plan.
5. Generate migration checklist.
6. Generate observability checklist.

Acceptance criteria:

- Failing required gates block ship readiness.
- Production deployment is not run automatically.

---

### 12.19 `/hf-status`

Purpose: Show workflow status.

Output:

```text
Current phase
Current active plan
Current task
Completed tasks
Blocked tasks
Unresolved questions
Recent decisions
Quality gate status
Next recommended action
```

Acceptance criteria:

- Status can be shown at any time.
- Status is derived from `.hyperflow/state.json` and related artifacts.

---

### 12.20 `/hf-handoff`

Purpose: Generate compact continuation summary.

Output:

```text
.hyperflow/handoff.md
```

Acceptance criteria:

- Handoff includes phase, active plan, decisions, completed tasks, pending tasks, changed files, test commands, known failures, and next action.
- Handoff is sufficient for a fresh AI session to continue.

---

### 12.21 `/hf-reset`

Purpose: Reset workflow state.

Modes:

```text
soft
task
full
```

Acceptance criteria:

- Soft reset clears transient logs.
- Task reset resets current task only.
- Full reset requires explicit approval.

---

## 13. Skills: detailed requirements

### 13.1 Product/spec skills

#### `prd-normalizer`

Converts raw user intent into structured product requirements.

Must produce:

```text
Problem
Users
Goals
Functional requirements
Non-functional requirements
Constraints
Non-goals
Assumptions
```

#### `prd-atomizer`

Breaks complete PRD documents into atomic specs, questions, and decisions.

Must produce:

```text
Atomic spec candidates
Atomic question candidates
Atomic decision candidates
PRD source mapping
Requirement IDs
Traceability links
```

#### `requirements-interviewer`

Generates clarification questions.

Rules:

```text
Ask only blocking questions.
Limit to seven questions per round.
Explain what each question blocks.
Record answered questions as decisions.
```

#### `acceptance-criteria-writer`

Produces verifiable acceptance criteria.

Supported formats:

```text
Given/When/Then
EARS-style requirements
Measurable checklist criteria
```

#### `edge-case-enumerator`

Finds failure modes.

Categories:

```text
Invalid input
Empty state
Permission boundary
Race condition
External service failure
Network failure
Concurrency
Idempotency
Time/date issue
Localization issue
Migration issue
```

#### `ears-spec-writer`

Writes clear requirements in EARS-like style.

Example:

```text
WHEN a user submits invalid credentials,
THE SYSTEM SHALL return a generic authentication error.
```

#### `gherkin-writer`

Writes BDD feature scenarios.

Rules:

```text
Use for user-facing behavior.
Avoid internal implementation details.
Keep scenarios independent.
```

#### `stack-questionnaire`

Asks stack questions when the repository does not reveal a stack.

Required questions:

```text
Primary language
Backend framework
Frontend framework
Runtime
Package manager
Database
API style
Deployment target
Testing preference if any
```

#### `dependency-questionnaire`

Asks dependency questions based on specs and stack.

Examples:

```text
Authentication library
ORM/database client
Validation library
Queue/background job system
Payment provider
Email provider
Object storage
Observability tools
```

---

### 13.2 Architecture skills

#### `architecture-planner`

Produces minimal architecture.

Must include:

```text
Modules
Boundaries
Public interfaces
Data flow
Failure modes
Deployment assumptions
```

#### `replanning-strategist`

Regenerates plans from user feedback.

Must include:

```text
Previous plan summary
User dissatisfaction or new constraints
Changed assumptions
New plan
Plan comparison
Migration from old plan to new plan
```

#### `dependency-mapper`

Finds internal and external dependencies.

Must output:

```text
Dependency graph
Blocked tasks
Parallelizable tasks
Risky dependencies
```

#### `api-contract-designer`

Creates API contracts.

Supported outputs:

```text
OpenAPI
GraphQL schema
Protobuf
JSON schema
TypeScript interfaces
Python protocols
```

#### `data-model-designer`

Creates data model and migration plan.

Must include:

```text
Entities
Fields
Indexes
Constraints
Migration notes
Rollback notes
```

---

### 13.3 Task planning skills

#### `task-dag-builder`

Generates task graph.

Each task must be:

```text
Small
Testable
Independently reviewable
Dependency-aware
Mapped to atomic spec IDs
Mapped to acceptance criteria
Mapped to expected tests
```

---

### 13.4 Testing skills

#### `test-library-selector`

Selects testing tools dynamically.

Decision order:

```text
1. Existing repo conventions
2. Existing dependencies
3. User-declared stack
4. Framework defaults
5. Minimal ecosystem standard
6. User override
```

#### `aat-test-writer`

Enforces Arrange/Act/Assert.

Rules:

```text
Arrange: setup fixtures and inputs.
Act: perform one operation.
Assert: verify behavior.
Avoid multiple unrelated acts.
```

#### `bdd-test-writer`

Writes BDD tests.

Rules:

```text
BDD validates user-observable behavior.
Step definitions should reuse test utilities.
Step definitions should not contain business logic.
```

#### `regression-test-writer`

Writes bugfix regression tests.

Rules:

```text
Reproduce the bug first.
Assert the corrected behavior.
Keep regression tests focused.
Link test to bug spec ID.
```

#### `characterization-test-writer`

Writes behavior-preserving tests before refactors.

Rules:

```text
Capture current intended behavior.
Avoid asserting accidental implementation details.
Use before refactor changes.
```

#### `fixture-factory`

Creates fixtures and factories.

Rules:

```text
Deterministic by default.
Random only for property/fuzz tests.
Avoid global mutable fixture state.
```

#### `property-test-generator`

Generates invariant-based tests.

Examples:

```text
Serialization round trips
Idempotency
Validation boundaries
Authorization invariants
Ordering invariants
```

#### `fuzz-harness-writer`

Generates fuzz harnesses.

Modes:

```text
smoke
targeted
deep
```

#### `ablation-test-planner`

Plans behavior-removal tests.

Targets:

```text
Auth checks
Tenant filters
Input validation
Password hashing
2FA verification
Payment amount validation
Idempotency checks
Permission policies
```

#### `mutation-sensitivity-checker`

Checks whether tests detect behavior changes.

Purpose:

```text
Coverage says code executed.
Mutation sensitivity says tests actually care about behavior.
```

---

### 13.5 Implementation skills

#### `tdd-red-green-refactor`

Enforces TDD loop:

```text
1. Write failing test.
2. Confirm failure.
3. Write minimal code.
4. Confirm pass.
5. Refactor.
6. Confirm pass again.
```

#### `minimal-diff-editor`

Prevents broad AI rewrites.

Rules:

```text
Prefer local patches.
Do not reformat unrelated files.
Preserve public APIs unless required.
Explain every modified file.
```

---

### 13.6 Quality/security skills

#### `secure-code-review`

Checks:

```text
Authentication
Authorization
Input validation
Injection
Secrets
Logging
File handling
SSRF
Unsafe deserialization
Dependency risks
Crypto misuse
```

#### `observability-planner`

Adds minimal observability.

Checks:

```text
Logs
Metrics
Traces
Health checks
Correlation IDs
Failure visibility
```

#### `ci-gate-designer`

Generates CI quality gates.

Typical gates:

```text
install
lint
typecheck
unit
integration
bdd
coverage
fuzz smoke
security scan
build
```

#### `release-checklist-writer`

Creates release checklist.

Includes:

```text
Migrations
Environment variables
Rollback
Observability
Known limitations
Manual QA
```

---

### 13.7 Token efficiency skills

#### `context-budgeter`

Selects minimum context for the current action.

Rules:

```text
Prefer relevant atomic specs over all specs.
Prefer active plan sections over all plans.
Prefer diffs over full files.
Prefer failure summaries over raw logs.
Prefer task-specific files over whole repo.
```

#### `failure-log-compressor`

Compresses noisy logs.

Output:

```text
Failing command
Failing files
Failing assertions
Likely root cause
Suggested next action
```

#### `handoff-writer`

Writes compact continuation state.

Must update after:

```text
Every phase
Every completed task
Every blocker
Before context exhaustion
Before session end
```

---

## 14. Plugin modules: detailed requirements

### 14.1 `hyperflow-core.ts`

Purpose: Main workflow state machine.

Responsibilities:

1. Read and validate state.
2. Enforce legal transitions.
3. Track current phase.
4. Track current task.
5. Track active plan.
6. Track gate status.
7. Prevent illegal jumps.
8. Enforce atomic artifact structure.
9. Trigger stack prompting when stack is unknown.

Valid states:

```text
EMPTY
INITIALIZED
STACK_UNKNOWN
STACK_SELECTED
PRD_CAPTURED
PRD_ATOMIZED
SPEC_DRAFTED
SPEC_BLOCKED
SPEC_CONFIRMED
PLAN_DRAFTED
PLAN_REJECTED
PLAN_CONFIRMED
TASKS_READY
TEST_STRATEGY_READY
IMPLEMENTING
IMPLEMENTED
VERIFYING
VERIFIED
SHIP_READY
HANDOFF_READY
BLOCKED
```

Illegal transitions:

```text
SPEC_DRAFTED → IMPLEMENTING
PLAN_DRAFTED → SHIP_READY
PLAN_REJECTED → TASKS_READY
IMPLEMENTING → SHIP_READY
BLOCKED → SHIP_READY
STACK_UNKNOWN → PLAN_DRAFTED
```

---

### 14.2 `hyperflow-router.ts`

Purpose: Route commands to agents.

Routing table:

```text
/hf-init       → hyper-conductor
/hf-load-prd   → prd-ingestor
/hf-spec       → spec-architect
/hf-bugfix     → spec-architect + build-engineer
/hf-refactor   → spec-architect + build-engineer
/hf-clarify    → product-interviewer
/hf-plan       → planning-master
/hf-replan     → planning-master
/hf-tasks      → task-slicer
/hf-testmap    → test-strategist
/hf-implement  → build-engineer
/hf-next       → build-engineer
/hf-loop       → hyper-conductor
/hf-verify     → review-sentinel
/hf-fuzz       → fuzz-smith
/hf-ablate     → ablation-analyst
/hf-review     → review-sentinel
/hf-ship       → release-guardian
/hf-handoff    → context-steward
```

---

### 14.3 `hyperflow-context.ts`

Purpose: Token efficiency layer.

Responsibilities:

1. Build phase-specific context packs.
2. Exclude raw logs from prompt.
3. Include only relevant files.
4. Summarize stale context.
5. Deduplicate repeated artifacts.
6. Select atomic specs by task relation.
7. Select decisions by relevance.

Context packs:

```text
prd-pack:
  prd/source.md
  prd/index.json
  unresolved question summaries

spec-pack:
  relevant specs only
  related questions
  related decisions

plan-pack:
  relevant specs summary
  active plan
  architecture files

task-pack:
  selected task
  related spec IDs
  related decision IDs
  relevant files
  test-map.json

verify-pack:
  changed files
  compressed failures
  quality gates
```

---

### 14.4 `hyperflow-permissions.ts`

Purpose: Phase-aware permission policy.

Policy:

```text
Spec phase:
  edit .hyperflow only
  no application code edits
  no destructive bash

PRD ingestion phase:
  read provided PRD
  edit .hyperflow only
  no application code edits

Plan phase:
  edit .hyperflow only
  read app code
  no app code edits

Re-plan phase:
  edit .hyperflow/plans and decisions only
  no app code edits

Implementation phase:
  app code edits allowed
  bash ask
  dependency install ask

Bugfix phase:
  app code edits allowed after regression test generated
  bash ask

Refactor phase:
  app code edits allowed after characterization tests exist or are confirmed sufficient
  bash ask

Verification phase:
  review agents read-only
  bash ask

Ship phase:
  CI config edits ask
  deploy commands deny by default
```

---

### 14.5 `hyperflow-checkpoints.ts`

Purpose: Human approval gate.

Required approvals:

```text
Accept atomic specs
Accept architecture plan
Activate re-planned plan
Install dependency
Run migration
Modify security-critical code
Delete files
Commit changes
Deploy
Allow behavior change during refactor
```

---

### 14.6 `hyperflow-telemetry.ts`

Purpose: Measure workflow performance.

Metrics:

```text
Phase duration
PRD sections atomized
Atomic specs created
Questions resolved
Decisions recorded
Plan versions generated
Tasks completed
Repair loops per task
Tests generated
Tests passed
Coverage
Fuzz failures
Ablation sensitivity
Approximate token budget per phase
Human approvals required
```

---

## 15. Tools: detailed requirements

### 15.1 Detection tools

#### `hf_detect_stack`

Detects:

```text
Languages
Frameworks
Package managers
Test runners
Build tools
Linters
Formatters
Typecheckers
CI provider
Container tooling
Database tooling
```

Output example:

```json
{
  "status": "detected",
  "languages": ["typescript"],
  "frameworks": ["react", "vite"],
  "packageManager": "bun",
  "testRunners": ["vitest"],
  "linters": ["eslint"],
  "typecheck": "tsc --noEmit",
  "ci": "github-actions"
}
```

If no stack is detected:

```json
{
  "status": "unknown",
  "languages": [],
  "frameworks": [],
  "requiresUserStackInput": true
}
```

#### `hf_prompt_for_stack`

Asks for stack when detection fails.

Required fields:

```text
Primary language
Backend framework
Frontend framework
Runtime
Package manager
Database
API style
Deployment target
Testing preference
```

#### `hf_detect_project_conventions`

Detects:

```text
Naming conventions
Folder structure
Import style
Test file naming
Fixture patterns
API patterns
Architecture conventions
```

---

### 15.2 State tools

#### `hf_read_state`

Reads `.hyperflow/state.json`.

#### `hf_write_state`

Writes `.hyperflow/state.json`.

#### `hf_update_task`

Updates task status.

Allowed statuses:

```text
pending
in_progress
blocked
failed
passed
skipped
```

---

### 15.3 PRD/spec tools

#### `hf_ingest_prd`

Reads user-provided PRD document path.

Outputs:

```text
.hyperflow/prd/source.md
.hyperflow/prd/index.json
.hyperflow/prd/extracted-summary.md
```

#### `hf_atomize_prd`

Breaks PRD into atomic artifacts.

Outputs:

```text
.hyperflow/specs/SPEC-*.md
.hyperflow/questions/Q-*.md
.hyperflow/decisions/DEC-*.md
```

#### `hf_write_atomic_spec`

Writes one atomic spec file.

Spec schema:

```yaml
id: SPEC-0001
title: Tenant-scoped project listing
type: feature
source: docs/product-prd.md#section-4
status: draft
related_decisions: []
related_questions: []
acceptance_criteria: []
edge_cases: []
```

#### `hf_write_atomic_question`

Writes one atomic question file.

Question schema:

```yaml
id: Q-0001
title: Which database should be used?
status: unresolved
blocks:
  - PLAN-0001
  - SPEC-0003
reason: The data model and migration tooling depend on this decision.
answer: null
resolved_by: null
```

#### `hf_write_atomic_decision`

Writes one atomic decision file.

Decision schema:

```yaml
id: DEC-0001
title: Use PostgreSQL as primary database
status: accepted
context: The app requires relational multi-tenant data.
decision: Use PostgreSQL.
consequences:
  - Migrations are required.
  - Tenant indexes must be designed.
related_specs:
  - SPEC-0001
resolved_questions:
  - Q-0001
```

#### `hf_resolve_question`

Marks a question resolved and links it to a decision.

#### `hf_validate_specs`

Checks:

```text
Each spec has title
Each spec has type
Each spec has acceptance criteria or reason why not
Each spec has status
Open questions are separated
Decisions are linked where relevant
```

---

### 15.4 Planning tools

#### `hf_write_plan`

Writes:

```text
.hyperflow/plans/PLAN-*.md
.hyperflow/architecture/ARCH-*.md
.hyperflow/contracts/*
```

#### `hf_validate_plan`

Checks:

```text
Plan maps to atomic specs
Risks listed
Dependencies listed
Architecture minimal
Test strategy possible
No obvious missing data/API layer
No unresolved stack question remains
```

#### `hf_activate_plan`

Activates selected plan:

```text
.hyperflow/active-plan.md
```

---

### 15.5 Task tools

#### `hf_write_tasks`

Writes `.hyperflow/tasks.json`.

Task schema:

```json
{
  "id": "HF-001",
  "title": "Implement email validation",
  "description": "Validate user email before registration.",
  "type": "implementation",
  "priority": "high",
  "dependsOn": [],
  "relatedSpecs": ["SPEC-0001"],
  "relatedDecisions": ["DEC-0002"],
  "filesLikelyTouched": [],
  "acceptanceCriteria": [
    "Invalid emails are rejected with a validation error."
  ],
  "testExpectations": [
    "Unit test invalid emails",
    "Property test random invalid email-like strings"
  ],
  "status": "pending",
  "risk": "low"
}
```

#### `hf_next_task`

Selects next task by:

```text
Unblocked status
Priority
Dependency count
Risk
Testability
```

---

### 15.6 Testing tools

#### `hf_select_tests`

Selects test libraries.

Output example:

```json
{
  "unit": "vitest",
  "component": "@testing-library/react",
  "bdd": "cucumber-js",
  "property": "fast-check",
  "coverage": "vitest coverage",
  "commands": {
    "unit": "bunx vitest run",
    "coverage": "bunx vitest run --coverage",
    "property": "bunx vitest run tests/property",
    "bdd": "bunx cucumber-js"
  },
  "missingDependencies": ["fast-check", "@cucumber/cucumber"]
}
```

#### `hf_generate_test_command`

Generates targeted command for a task.

#### `hf_run_tests`

Runs tests and saves logs.

#### `hf_parse_failures`

Compresses failure logs into actionable summaries.

---

### 15.7 Fuzz tools

#### `hf_run_fuzz`

Modes:

```text
smoke
targeted
deep
```

Default limits:

```json
{
  "smokeRuns": 100,
  "targetedRuns": 1000,
  "deepRuns": 10000,
  "timeoutSeconds": 60
}
```

---

### 15.8 Ablation tools

#### `hf_run_ablation`

Workflow:

```text
Create temporary patch
Disable selected behavior
Run targeted tests
Record whether tests fail
Restore original code
```

Output example:

```json
{
  "ok": true,
  "target": "auth.validatePassword",
  "ablation": "return true",
  "testsFailedAsExpected": true,
  "meaningfulCoverage": true
}
```

---

### 15.9 Quality tools

#### `hf_detect_spec_drift`

Checks:

```text
Task implemented but atomic spec not satisfied
Code adds behavior not in specs
Tests assert behavior absent from specs
API contract mismatch
```

#### `hf_detect_behavior_drift`

Checks behavior changes during refactors.

Used by:

```text
/hf-refactor
/hf-review
/hf-verify
```

#### `hf_score_quality`

Output example:

```json
{
  "overall": 91,
  "specCompliance": 95,
  "testQuality": 88,
  "coverage": 90,
  "security": 92,
  "maintainability": 89,
  "fuzzResilience": 85,
  "ablationSensitivity": 90,
  "behaviorDrift": 0
}
```

---

### 15.10 Release tools

#### `hf_generate_ci`

Generates CI files.

#### `hf_generate_release_notes`

Writes `.hyperflow/release.md`.

#### `hf_handoff`

Writes `.hyperflow/handoff.md`.

---

## 16. Dynamic testing library selection

HyperFlow must never hardcode one testing library globally.

### 16.1 Selection rules

1. Prefer existing project test framework.
2. Prefer native ecosystem tools.
3. Prefer user-declared stack when repository is empty.
4. Prefer minimal dependency additions.
5. Separate unit, integration, BDD, property/fuzz, and coverage tools.
6. Ask before installing anything.
7. Generate commands even if libraries are missing.
8. Record all decisions in `.hyperflow/test-map.json`.
9. Store dependency choices as atomic decisions under `.hyperflow/decisions/`.

### 16.2 Language matrix

| Ecosystem | Unit / integration | BDD | Property / fuzz | Coverage | Default policy |
|---|---|---|---|---|---|
| TypeScript + Vite | Vitest | Cucumber.js | fast-check | Vitest coverage / c8 | Prefer Vitest |
| TypeScript + Next.js | Jest or Vitest | Cucumber.js / Playwright BDD | fast-check | Jest/Vitest coverage | Detect existing |
| Node API | Vitest/Jest | Cucumber.js | fast-check | c8 | Prefer Vitest for new |
| Python | pytest | behave / pytest-bdd | Hypothesis | pytest-cov | Prefer pytest |
| FastAPI | pytest + httpx | behave / pytest-bdd | Hypothesis | pytest-cov | Add httpx if needed |
| Django | pytest-django or Django TestCase | behave-django | Hypothesis | coverage.py | Prefer existing |
| Go | go test | godog | native fuzz / gopter | go test -cover | No dependency if native fuzz enough |
| Java | JUnit 5 | Cucumber JVM | jqwik / QuickTheories | JaCoCo | Prefer JUnit 5 |
| Kotlin | Kotest / JUnit 5 | Cucumber JVM | Kotest property | JaCoCo | Prefer existing |
| C#/.NET | xUnit / NUnit | Reqnroll / SpecFlow | FsCheck | coverlet | Prefer xUnit for new |
| Rust | cargo test | cucumber-rs | proptest / cargo-fuzz | cargo llvm-cov | Prefer proptest first |
| Ruby | RSpec / Minitest | Cucumber | Rantly / PropCheck | SimpleCov | Prefer existing |
| PHP | Pest / PHPUnit | Behat | custom generators / infection | pcov/Xdebug | Prefer Pest if greenfield |
| C/C++ | Catch2 / GoogleTest | custom | libFuzzer / AFL++ | llvm-cov/gcov | Ask before setup |

---

## 17. Quality gates

Default quality gates:

```json
{
  "gates": {
    "stackKnown": {
      "required": true
    },
    "specsAtomic": {
      "required": true
    },
    "openQuestionsResolved": {
      "required": true
    },
    "planApproved": {
      "required": true
    },
    "tasksAtomic": {
      "required": true
    },
    "testsExist": {
      "required": true
    },
    "unitTestsPass": {
      "required": true
    },
    "typecheckPasses": {
      "required": true
    },
    "lintPasses": {
      "required": true
    },
    "coverageMinimum": {
      "required": false,
      "threshold": 80
    },
    "bddPasses": {
      "required": false
    },
    "fuzzSmokePasses": {
      "required": true
    },
    "ablationSensitive": {
      "required": true
    },
    "securityReviewPasses": {
      "required": true
    },
    "specDrift": {
      "required": true,
      "maximum": 0
    },
    "behaviorDriftForRefactor": {
      "required": true,
      "maximum": 0
    }
  }
}
```

Gate philosophy:

```text
Atomic specs prove intent is decomposed.
Questions prove ambiguity is explicit.
Decisions prove assumptions are auditable.
Unit tests prove local behavior.
BDD proves user-facing behavior.
Fuzz/property tests prove resilience over input space.
Ablation proves tests actually catch missing behavior.
Spec drift proves the implementation still matches intent.
Behavior drift checks prove refactors preserve behavior.
```

---

## 18. State model

### 18.1 `.hyperflow/state.json`

Schema:

```json
{
  "version": 1,
  "phase": "INITIALIZED",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-01T00:00:00.000Z",
  "project": {
    "name": "example-project",
    "root": ".",
    "languages": [],
    "frameworks": [],
    "packageManager": null,
    "ci": null,
    "stackStatus": "unknown"
  },
  "activePlanId": null,
  "currentTaskId": null,
  "approvals": {
    "specsApproved": false,
    "planApproved": false,
    "dependenciesApproved": []
  },
  "artifactCounters": {
    "spec": 0,
    "question": 0,
    "decision": 0,
    "plan": 0
  },
  "gates": {},
  "metrics": {
    "tasksCompleted": 0,
    "repairLoops": 0,
    "fuzzRuns": 0,
    "ablationRuns": 0,
    "planVersions": 0
  }
}
```

### 18.2 `.hyperflow/specs/SPEC-*.md`

Schema:

```yaml
id: SPEC-0001
title: Example spec
type: feature | bugfix | refactor | constraint | non_goal | quality
status: draft | confirmed | implemented | verified
source: null
related_questions: []
related_decisions: []
acceptance_criteria: []
edge_cases: []
```

### 18.3 `.hyperflow/questions/Q-*.md`

Schema:

```yaml
id: Q-0001
title: Example question
status: unresolved | resolved | deferred
blocks: []
reason: null
answer: null
resolved_by: null
```

### 18.4 `.hyperflow/decisions/DEC-*.md`

Schema:

```yaml
id: DEC-0001
title: Example decision
status: proposed | accepted | rejected | superseded
context: null
decision: null
consequences: []
related_specs: []
resolved_questions: []
supersedes: []
```

### 18.5 `.hyperflow/tasks.json`

Schema:

```json
{
  "version": 1,
  "tasks": [],
  "blocked": [],
  "completed": []
}
```

### 18.6 `.hyperflow/test-map.json`

Schema:

```json
{
  "version": 1,
  "language": null,
  "framework": null,
  "packageManager": null,
  "unit": null,
  "integration": null,
  "bdd": null,
  "property": null,
  "fuzz": null,
  "coverage": null,
  "lint": null,
  "typecheck": null,
  "commands": {},
  "missingDependencies": []
}
```

### 18.7 `.hyperflow/quality-report.json`

Schema:

```json
{
  "version": 1,
  "overall": null,
  "gates": [],
  "failures": [],
  "warnings": [],
  "recommendations": [],
  "logs": {},
  "generatedAt": null
}
```

---

## 19. Permissions and safety requirements

### 19.1 Default permissions

```text
Read: allowed
Edit: ask by default
Bash: ask by default
Dependency install: ask
File deletion: ask
Migration: ask
Commit: ask
Deploy: deny by default
```

### 19.2 Phase-specific safety

PRD ingestion phase:

```text
Can read provided PRD.
Can edit .hyperflow only.
Cannot edit application code.
```

Spec phase:

```text
Can edit .hyperflow only.
Cannot edit application code.
Cannot run destructive bash.
```

Planning phase:

```text
Can read application code.
Can edit .hyperflow only.
Cannot edit application code.
```

Re-plan phase:

```text
Can edit plans and decisions.
Cannot edit application code.
Previous plans must be preserved.
```

Implementation phase:

```text
Can edit application code.
Must ask before installing dependencies.
Must ask before running migrations.
```

Bugfix phase:

```text
Can edit application code only after regression test is generated.
Must preserve bug spec traceability.
```

Refactor phase:

```text
Can edit application code only after characterization tests exist or are confirmed sufficient.
Behavior changes require explicit approval.
```

Verification phase:

```text
Review agents are read-only.
Can run test commands with approval if needed.
```

Release phase:

```text
Can generate CI and release artifacts.
Cannot deploy by default.
```

---

## 20. Token efficiency requirements

HyperFlow must reduce token waste through:

1. Persistent state files.
2. Compact handoff summaries.
3. Phase-specific context packs.
4. Atomic spec selection.
5. Atomic decision selection.
6. Diff-based reasoning.
7. Targeted file selection.
8. Failure-log compression.
9. Avoiding full repo context unless necessary.
10. Avoiding repeated long prompts.
11. Loading skills only when needed.
12. Summarizing completed tasks immediately.

### 20.1 Context budget rules

PRD ingestion phase:

```text
Include PRD document chunks and extraction summaries.
Do not include full codebase unless stack detection requires it.
```

Spec phase:

```text
Include PRD snippet, relevant specs, related questions, and related decisions.
Do not include full codebase.
```

Plan phase:

```text
Include confirmed specs, accepted decisions, stack detection, selected architecture files.
```

Task phase:

```text
Include only current task, related specs, related decisions, relevant files, test map.
```

Verification phase:

```text
Include changed files, compressed logs, quality gates.
```

Release phase:

```text
Include quality report, test map, deployment conventions.
```

---

## 21. Packaging requirements

### 21.1 Package commands

```bash
bunx opencode-hyperflow install
bunx opencode-hyperflow doctor
bunx opencode-hyperflow init
bunx opencode-hyperflow status
bunx opencode-hyperflow export
```

### 21.2 Installer behavior

Installer must:

1. Verify repository root.
2. Detect OpenCode configuration.
3. Create `.opencode/` subdirectories.
4. Copy agents.
5. Copy commands.
6. Copy skills.
7. Copy tools.
8. Copy plugins.
9. Create `.hyperflow/`.
10. Create atomic artifact folders.
11. Merge OpenCode config safely.
12. Run doctor checks.

### 21.3 Installer acceptance criteria

- Install is idempotent.
- Existing user files are not overwritten without backup or approval.
- Config merge preserves user settings.
- Doctor reports missing dependencies clearly.

---

## 22. Doctor requirements

`opencode-hyperflow doctor` must check:

```text
OpenCode installed
.opencode exists
commands installed
agents installed
skills installed
tools installed
plugins registered
.hyperflow exists
.hyperflow/specs exists
.hyperflow/questions exists
.hyperflow/decisions exists
.hyperflow/plans exists
state.json valid
test-map valid
package manager detected or stack marked unknown
git repository detected
test command works if configured
lint command works if configured
```

Example output:

```text
HyperFlow Doctor

✓ OpenCode config found
✓ Agents installed: 16
✓ Commands installed: 21
✓ Skills installed: 34
✓ Tools installed: 34
✓ .hyperflow/state.json valid
✓ Atomic folders found
⚠ Stack unknown: run /hf-init stack setup or answer stack questions
⚠ BDD not configured
⚠ Fuzz library not selected yet
✓ Ready for /hf-spec or /hf-load-prd
```

---

## 23. MVP scope

### 23.1 MVP v0.1

Agents:

```text
hyper-conductor
spec-architect
prd-ingestor
planning-master
test-strategist
build-engineer
review-sentinel
context-steward
```

Commands:

```text
/hf-init
/hf-load-prd
/hf-spec
/hf-plan
/hf-replan
/hf-tasks
/hf-testmap
/hf-implement
/hf-verify
/hf-handoff
```

Tools:

```text
hf_detect_stack
hf_prompt_for_stack
hf_read_state
hf_write_state
hf_ingest_prd
hf_atomize_prd
hf_write_atomic_spec
hf_write_atomic_question
hf_write_atomic_decision
hf_select_tests
hf_next_task
hf_run_tests
hf_parse_failures
hf_handoff
```

Skills:

```text
prd-normalizer
prd-atomizer
acceptance-criteria-writer
task-dag-builder
test-library-selector
aat-test-writer
tdd-red-green-refactor
minimal-diff-editor
context-budgeter
failure-log-compressor
handoff-writer
stack-questionnaire
dependency-questionnaire
```

### 23.2 v0.2

Add:

```text
/hf-bugfix
/hf-refactor
BDD
Coverage
Security review
CI generation
Regression tests
Characterization tests
```

### 23.3 v0.3

Add:

```text
Property/fuzz tests
Ablation checks
Spec drift detector
Behavior drift detector
Quality scoring
```

### 23.4 v1.0

Add:

```text
Parallel task execution
Browser automation
Multi-repo support
Release automation
Telemetry dashboard
Advanced re-planning comparison
AST-aware ablation
```

---

## 24. Success metrics

### 24.1 Speed metrics

1. Time from PRD to atomic specs.
2. Time from imported PRD to task graph.
3. Time from spec to task graph.
4. Time per implemented task.
5. Number of repair loops per task.
6. Time from PRD to verified implementation.
7. Time saved by reusing handoff summaries.

### 24.2 Quality metrics

1. Test pass rate.
2. Coverage percentage.
3. Mutation/ablation sensitivity.
4. Number of spec drift findings.
5. Number of behavior drift findings in refactors.
6. Security findings per feature.
7. Post-release defect rate.
8. Regression recurrence rate after bugfixes.

### 24.3 Token efficiency metrics

1. Approximate tokens per phase.
2. Approximate tokens per completed task.
3. Number of compressed logs.
4. Number of context pack loads.
5. Handoff reuse success rate.
6. Average number of atomic specs loaded per task.

### 24.4 Adoption metrics

1. Number of projects initialized.
2. Number of completed HyperFlow cycles.
3. Number of PRDs ingested.
4. Number of plan versions generated.
5. Number of commands used per project.
6. Drop-off phase.
7. User override frequency.

---

## 25. Risks and mitigations

### Risk 1: AI generates incorrect specs

Mitigation:

```text
Require spec approval.
Separate open questions from confirmed requirements.
Use acceptance criteria validation.
Store specs atomically for review.
```

### Risk 2: AI atomizes PRD incorrectly

Mitigation:

```text
Maintain PRD source index.
Map each atomic spec to source section.
Allow user correction.
Validate coverage of PRD sections.
```

### Risk 3: AI writes weak tests

Mitigation:

```text
Enforce AAT.
Use ablation/mutation checks.
Use independent review agent.
```

### Risk 4: AI over-edits code

Mitigation:

```text
Use minimal-diff-editor skill.
Use task-scoped implementation.
Use diff review.
```

### Risk 5: Dependency sprawl

Mitigation:

```text
Prefer existing dependencies.
Ask before installing.
Use minimal ecosystem defaults.
Record dependency decisions atomically.
```

### Risk 6: Token bloat

Mitigation:

```text
Use context packs.
Use atomic spec selection.
Use handoff summaries.
Compress logs.
Use task-specific file loading.
```

### Risk 7: Unsafe commands

Mitigation:

```text
Phase-aware permissions.
Approval checkpoints.
Deny production deployment by default.
```

### Risk 8: Existing project incompatibility

Mitigation:

```text
Detect conventions.
Use adapters.
Allow user overrides.
Start with read-only analysis.
```

### Risk 9: Empty repository has no identifiable stack

Mitigation:

```text
Ask stack questions.
Record stack decisions.
Ask dependency questions based on specs.
Do not plan or select tests until stack is known.
```

### Risk 10: User dislikes generated plan

Mitigation:

```text
Use planning-master as primary agent.
Provide /hf-replan.
Preserve plan versions.
Record re-planning feedback as decisions.
```

---

## 26. Open questions

1. Should the addon ship as a Bun-first package, npm package, or both?
2. Should `.hyperflow/` artifacts be committed by default?
3. Should the addon include a built-in lightweight UI for status?
4. Should deep fuzzing be integrated into CI by default or opt-in only?
5. Should ablation use AST-aware transforms or simpler patch-based mutation first?
6. Should telemetry be local-only by default?
7. Should the addon support model routing directly, or leave model selection to OpenCode?
8. How should cross-repo or monorepo task graphs be represented?
9. Should release automation ever perform actual deployment, or only generate instructions?
10. Should PRD ingestion support non-markdown document formats in v1.0?
11. Should unresolved low-risk questions be deferrable while blocking questions remain mandatory?
12. How should conflicting decisions be resolved and superseded?

---

## 27. Final acceptance criteria for v1.0

OpenCode HyperFlow v1.0 is successful when:

1. A user can install it with one command.
2. A user can run `/hf-init` and get valid project detection or stack questions.
3. A user can run `/hf-load-prd` and have a complete PRD document broken into atomic specs, questions, and decisions.
4. A user can run `/hf-spec` and receive atomic structured specs from freeform input.
5. A user can run `/hf-bugfix` and receive a regression-first bugfix workflow.
6. A user can run `/hf-refactor` and receive a behavior-preserving refactor workflow.
7. A user can run `/hf-plan` and receive a stack-aware technical plan from `planning-master`.
8. A user can run `/hf-replan` and generate a new plan version based on feedback.
9. A user can run `/hf-tasks` and receive an atomic task graph.
10. A user can run `/hf-testmap` and receive language-aware testing choices.
11. A user can run `/hf-implement` and see a TDD loop execute.
12. A user can run `/hf-verify` and receive a quality report.
13. Fuzz/property tests can run in smoke mode for supported ecosystems.
14. Ablation checks can verify test sensitivity for critical behavior.
15. Security review can run as a read-only quality gate.
16. Behavior drift detection can run for refactors.
17. CI/CD artifacts can be generated.
18. Handoff summaries can allow future sessions to continue without full prior context.
19. The addon does not install dependencies, delete files, run migrations, commit, or deploy without approval.
20. The command surface remains simple despite the internal system being fully featured.

---

## 28. Product principle summary

OpenCode HyperFlow should feel like a disciplined engineering team compressed into an addon:

```text
PRDIngestor turns documents into atomic artifacts.
SpecArchitect clarifies what to build.
ProductInterviewer resolves ambiguity.
PlanningMaster decides and revises how to build it.
TaskSlicer makes it executable.
TestStrategist decides how to prove it works.
BuildEngineer implements it test-first.
FuzzSmith attacks the input space.
AblationAnalyst checks whether tests are meaningful.
ReviewSentinel checks drift and quality.
SecurityAuditor checks dangerous paths.
ReleaseGuardian prepares the ship package.
ContextSteward keeps the whole system token-efficient.
HyperConductor keeps everyone in order.
```

The product wins if it lets a developer move at AI speed while preserving senior-engineering discipline.

