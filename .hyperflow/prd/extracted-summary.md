# Extracted PRD Summary

## Product Requirements Document: OpenCode HyperFlow Addon

No prose content extracted.

## 1. Product identity

**Product name:** OpenCode HyperFlow **Package name:** `opencode-hyperflow` **Product type:** OpenCode addon / workflow plugin bundle **Primary platform:** OpenCode **Target users:** AI-assisted software developers, technical founders, software teams, AI coding workflow builders, internal platfor...

## 2. Executive summary

OpenCode HyperFlow is a minimal-command, fully featured addon for OpenCode that converts product intent into production-ready software through a structured AI-assisted development pipeline. The addon takes a user from: ```text PRD / feature idea / imported PRD document → atomic specifications → o...

## 3. Problem statement

AI coding agents can generate code quickly, but they often fail in predictable ways: 1. They start coding before requirements are clear. 2. They lose track of product intent over long sessions. 3. They generate code without strong acceptance criteria. 4. They create tests after implementation, pr...

## 4. Product vision

OpenCode HyperFlow should become a repeatable AI software delivery framework where: - The **PRD** is ingested as raw product intent. - The **atomic specs** are the source of truth for behavior. - The **questions folder** tracks unresolved ambiguity as independent items. - The **decisions folder**...

## 5. Goals

No prose content extracted.

## 5.1 Product goals

1. Provide an end-to-end PRD-to-release workflow for OpenCode. 2. Support both freeform PRD input and full PRD document ingestion. 3. Break complete PRD documents into atomic specs, questions, decisions, constraints, risks, and task candidates. 4. Keep the user-facing command surface small and me...

## 5.2 Engineering goals

1. Ship as a minimal installer package. 2. Use OpenCode-native extension points wherever possible. 3. Avoid bundling heavy testing frameworks directly. 4. Prefer detection and adapter logic over hardcoded assumptions. 5. Maintain deterministic state files. 6. Keep tools small, inspectable, and co...

## 6. Non-goals

OpenCode HyperFlow will not attempt to: 1. Replace human product judgment. 2. Deploy to production automatically by default. 3. Install dependencies without user approval. 4. Modify protected branches without user approval. 5. Guarantee correctness of AI-generated code without tests and review. 6...

## 7. Target users and personas

No prose content extracted.

## 7.1 Solo AI-augmented developer

**Profile:** A developer building products quickly with OpenCode. **Needs:** Speed, structure, tests, reduced cognitive load. **Pain points:** AI agents drift, forget context, skip tests, and produce fragile code. **Success condition:** Can go from feature idea or imported PRD to tested implement...

## 7.2 Technical founder

**Profile:** Founder building MVPs and internal tools. **Needs:** Fast iteration without technical debt explosion. **Pain points:** Too much manual planning and QA overhead. **Success condition:** Can load a full PRD document and have HyperFlow split it into specs, questions, decisions, plans, ta...

## 7.3 Senior engineer / architect

**Profile:** Experienced engineer supervising AI-generated work. **Needs:** Control, reviewability, minimal diffs, traceability. **Pain points:** AI code lacks design rationale and quality gates. **Success condition:** Can approve specs and plans, request re-planning, then let agents execute boun...

## 7.4 Internal platform team

**Profile:** Team standardizing AI coding workflows across a company. **Needs:** Repeatable process, policy enforcement, CI integration, safety gates. **Pain points:** Teams use AI inconsistently and produce unreviewable output. **Success condition:** Can distribute HyperFlow as a standard addon ...

## 7.5 AI coding workflow researcher

**Profile:** Developer experimenting with agent orchestration. **Needs:** Extensible framework, metrics, state machine, adapters. **Pain points:** Existing agents are monolithic or hard to evaluate. **Success condition:** Can modify agents, commands, skills, quality gates, and evaluation loops. ---

## 8. User journeys

No prose content extracted.

## 8.1 Greenfield feature journey

1. User initializes HyperFlow with `/hf-init`. 2. HyperFlow attempts to detect stack. 3. If no stack is identifiable, HyperFlow asks for the intended main stack: - language - framework - runtime - package manager - database - deployment target - frontend/backend split 4. User provides stack direc...

## 8.2 Complete PRD document ingestion journey

1. User writes or obtains a complete PRD document. 2. User places the PRD in the repository, for example: ```text docs/product-prd.md ``` 3. User runs: ```text /hf-load-prd docs/product-prd.md ``` 4. HyperFlow reads the PRD document. 5. HyperFlow extracts product goals, users, requirements, non-g...

## 8.3 Existing codebase journey

1. User runs `/hf-init` in an existing repository. 2. HyperFlow detects framework, package manager, test runner, linting, typechecking, CI, and project conventions. 3. User submits a feature request through `/hf-spec` or imports a PRD through `/hf-load-prd`. 4. HyperFlow writes atomic specs const...

## 8.4 Bugfix journey

1. User runs `/hf-bugfix Invalid tenant users can see projects`. 2. HyperFlow converts the bug report into expected behavior and regression criteria. 3. HyperFlow creates atomic bug specs under `.hyperflow/specs/`. 4. HyperFlow records reproduction questions under `.hyperflow/questions/` if neede...

## 8.5 Refactor journey

1. User runs `/hf-refactor Refactor auth module without changing behavior`. 2. HyperFlow marks the work as behavior-preserving. 3. HyperFlow creates atomic refactor specs under `.hyperflow/specs/`. 4. HyperFlow generates characterization tests if coverage is insufficient. 5. HyperFlow creates ref...

## 8.6 Re-planning journey

1. User runs `/hf-plan`. 2. `planning-master` generates a technical plan. 3. User is not satisfied with the approach. 4. User runs: ```text /hf-replan Prefer FastAPI instead of Node, avoid GraphQL, use PostgreSQL and Redis ``` 5. HyperFlow records the re-planning feedback as an atomic decision. 6...

## 8.7 Release preparation journey

1. User runs `/hf-verify`. 2. HyperFlow confirms quality gates. 3. User runs `/hf-ship`. 4. HyperFlow generates CI config, release notes, migration checklist, rollback notes, and observability checklist. 5. HyperFlow refuses production deployment unless explicitly allowed. ---

## 9. Product architecture overview

HyperFlow is composed of five major layers: ```text User command layer → Agent orchestration layer → Skill reasoning layer → Tool execution layer → Persistent state/artifact layer ```

## 9.1 User command layer

The command layer exposes slash commands under `.opencode/commands`. Primary commands: ```text /hf-init /hf-load-prd /hf-spec /hf-bugfix /hf-refactor /hf-clarify /hf-plan /hf-replan /hf-tasks /hf-testmap /hf-implement /hf-next /hf-loop /hf-verify /hf-fuzz /hf-ablate /hf-review /hf-ship /hf-status...

## 9.2 Agent orchestration layer

Agents specialize by workflow phase and responsibility. Primary agents: ```text hyper-conductor spec-architect planning-master build-engineer review-sentinel ``` Subagents: ```text prd-ingestor product-interviewer task-slicer test-strategist bdd-writer fuzz-smith ablation-analyst security-auditor...

## 9.3 Skill reasoning layer

Skills are reusable instruction modules loaded on demand. Examples: ```text prd-normalizer prd-atomizer acceptance-criteria-writer test-library-selector tdd-red-green-refactor regression-test-writer characterization-test-writer fuzz-harness-writer secure-code-review context-budgeter handoff-write...

## 9.4 Tool execution layer

Tools perform deterministic operations: ```text hf_detect_stack hf_prompt_for_stack hf_ingest_prd hf_atomize_prd hf_select_tests hf_run_tests hf_run_fuzz hf_run_ablation hf_score_quality hf_handoff ```

## 9.5 Persistent state layer

All important workflow state is saved under `.hyperflow/`. Key artifacts: ```text .hyperflow/state.json .hyperflow/prd/ .hyperflow/specs/ .hyperflow/questions/ .hyperflow/decisions/ .hyperflow/plans/ .hyperflow/active-plan.md .hyperflow/tasks.json .hyperflow/test-map.json .hyperflow/quality-repor...

## 10. Required installed file structure

```text .opencode/ agents/ hyper-conductor.md spec-architect.md prd-ingestor.md product-interviewer.md planning-master.md task-slicer.md test-strategist.md bdd-writer.md fuzz-smith.md ablation-analyst.md build-engineer.md review-sentinel.md security-auditor.md release-guardian.md docs-librarian.m...

## 11. Agents: detailed requirements

No prose content extracted.

## 11.1 `hyper-conductor`

**Type:** Primary agent **Purpose:** Main orchestration agent. Responsibilities: 1. Read `.hyperflow/state.json` before taking action. 2. Determine the current workflow phase. 3. Route work to the correct primary agent or subagent. 4. Enforce phase order. 5. Enforce checkpoints. 6. Prevent skippi...

## 11.2 `spec-architect`

**Type:** Primary or subagent **Purpose:** Convert product intent into atomic structured specs. Responsibilities: 1. Normalize product requests. 2. Extract actors, user goals, constraints, non-goals, and success criteria. 3. Generate user journeys. 4. Generate acceptance criteria. 5. Generate edg...

## 11.3 `prd-ingestor`

**Type:** Subagent **Purpose:** Load and atomize complete PRD documents. Responsibilities: 1. Read a PRD file path provided by the user. 2. Preserve the raw PRD in `.hyperflow/prd/source.md`. 3. Create `.hyperflow/prd/index.json` mapping PRD sections to generated artifacts. 4. Extract product req...

## 11.4 `product-interviewer`

**Type:** Subagent **Purpose:** Ask blocking clarification questions. Responsibilities: 1. Identify missing product decisions. 2. Ask only questions that materially affect implementation or acceptance tests. 3. Limit the number of questions per round. 4. Record answers into atomic files under `.h...

## 11.5 `planning-master`

**Type:** Primary agent **Purpose:** Generate, critique, revise, and activate technical plans. Responsibilities: 1. Read atomic specs from `.hyperflow/specs/`. 2. Read resolved decisions from `.hyperflow/decisions/`. 3. Detect stack and conventions. 4. If stack is missing, ask for stack before pl...

## 11.6 `task-slicer`

**Type:** Subagent **Purpose:** Generate atomic task graph. Responsibilities: 1. Convert active plan into small tasks. 2. Attach dependencies. 3. Attach related spec IDs. 4. Attach acceptance criteria. 5. Attach test expectations. 6. Mark risk level. 7. Mark parallelizable tasks. 8. Write `.hyper...

## 11.7 `test-strategist`

**Type:** Subagent **Purpose:** Select and configure test strategy. Responsibilities: 1. Detect language and framework. 2. If detection fails, ask user for language and framework. 3. Detect existing test dependencies. 4. Prefer existing test framework. 5. Select unit, integration, BDD, property/f...

## 11.8 `bdd-writer`

**Type:** Subagent **Purpose:** Generate behavior tests. Responsibilities: 1. Write Gherkin scenarios for user-observable flows. 2. Generate step definition guidance. 3. Avoid BDD for purely internal logic. 4. Map BDD scenarios to acceptance criteria and spec IDs. Acceptance criteria: - Given use...

## 11.9 `fuzz-smith`

**Type:** Subagent **Purpose:** Generate fuzz and property tests. Responsibilities: 1. Identify fuzzable input surfaces. 2. Generate property tests. 3. Generate fuzz harnesses. 4. Run bounded fuzz smoke tests. 5. Compress fuzz failure output. Acceptance criteria: - Given a validator, parser, seri...

## 11.10 `ablation-analyst`

**Type:** Subagent **Purpose:** Verify test sensitivity by removing or disabling behavior. Responsibilities: 1. Select critical behavior. 2. Apply temporary ablation patch. 3. Run targeted tests. 4. Confirm tests fail as expected. 5. Restore original code. 6. Report test sensitivity. Acceptance c...

## 11.11 `build-engineer`

**Type:** Primary agent **Purpose:** Implement tasks through TDD/BDD. Responsibilities: 1. Select next unblocked task. 2. Read relevant atomic specs and active plan sections. 3. Write failing tests first. 4. Confirm expected failure. 5. Implement minimal code. 6. Run targeted tests. 7. Run relate...

## 11.12 `review-sentinel`

**Type:** Primary or subagent **Purpose:** Independent quality reviewer. Responsibilities: 1. Compare implementation to atomic specs. 2. Detect spec drift. 3. Detect behavior drift for refactors. 4. Review test quality. 5. Review maintainability. 6. Review security-sensitive paths. 7. Score quali...

## 11.13 `security-auditor`

**Type:** Subagent **Purpose:** Security review. Responsibilities: 1. Check authentication and authorization. 2. Check input validation. 3. Check injection risks. 4. Check secret leakage. 5. Check unsafe logging. 6. Check dependency risks. 7. Check file system and network boundaries. 8. Write `.h...

## 11.14 `release-guardian`

**Type:** Subagent **Purpose:** Prepare release artifacts. Responsibilities: 1. Confirm quality gates. 2. Generate CI configuration. 3. Generate release notes. 4. Generate rollback checklist. 5. Generate migration checklist. 6. Generate observability checklist. Acceptance criteria: - Given passin...

## 11.15 `docs-librarian`

**Type:** Subagent **Purpose:** Retrieve relevant docs with minimal token usage. Responsibilities: 1. Read local README and docs. 2. Inspect framework conventions. 3. Fetch external docs only when needed. 4. Summarize docs into compact notes. Acceptance criteria: - Given missing framework knowled...

## 11.16 `context-steward`

**Type:** Hidden/subagent **Purpose:** Maintain compact project memory. Responsibilities: 1. Summarize completed work. 2. Compress logs. 3. Update `.hyperflow/handoff.md`. 4. Maintain context packs. 5. Keep future prompts small. 6. Index atomic specs, questions, decisions, and active plan. Accept...

## 12. Commands: detailed requirements

No prose content extracted.

## 12.1 `/hf-init`

Purpose: Initialize HyperFlow in the repository. Inputs: ```text Optional flags: --force --minimal ``` Actions: 1. Create `.hyperflow/` if missing. 2. Create `.hyperflow/state.json`. 3. Create atomic folders: - `.hyperflow/prd/` - `.hyperflow/specs/` - `.hyperflow/questions/` - `.hyperflow/decisi...

## 12.2 `/hf-load-prd <path>`

Purpose: Load a complete PRD document and break it into atomic workflow artifacts. Inputs: ```text Path to markdown, text, or supported PRD document. ``` Actions: 1. Read the PRD document. 2. Save raw source to `.hyperflow/prd/source.md`. 3. Create `.hyperflow/prd/index.json`. 4. Extract product ...

## 12.3 `/hf-spec <prd>`

Purpose: Convert freeform product intent into atomic specs. Inputs: ```text Freeform product description. ``` Actions: 1. Save raw PRD snippet under `.hyperflow/prd/`. 2. Normalize PRD. 3. Generate clarification questions if needed. 4. Generate atomic specs. 5. Generate acceptance criteria. 6. Ge...

## 12.4 `/hf-bugfix <bug-report>`

Purpose: Start a regression-first bugfix workflow. Inputs: ```text Bug report, failing behavior, reproduction notes, or issue description. ``` Actions: 1. Convert bug report into expected behavior. 2. Create atomic bug specs. 3. Create reproduction questions if needed. 4. Generate regression test...

## 12.5 `/hf-refactor <goal>`

Purpose: Start a behavior-preserving refactor workflow. Inputs: ```text Refactor goal, target module, constraints, and non-goals. ``` Actions: 1. Create atomic refactor specs. 2. Mark behavior change as forbidden unless approved. 3. Check existing test coverage. 4. Generate characterization tests...

## 12.6 `/hf-clarify`

Purpose: Resolve open spec, stack, dependency, or architecture questions. Actions: 1. Read unresolved files in `.hyperflow/questions/`. 2. Ask remaining blocking questions. 3. Record answers as atomic decisions in `.hyperflow/decisions/`. 4. Mark related questions as resolved. 5. Update affected ...

## 12.7 `/hf-plan`

Purpose: Generate technical plan through `planning-master`. Actions: 1. Read atomic specs. 2. Read atomic decisions. 3. Detect stack. 4. If no stack is identifiable, ask stack questions. 5. Generate architecture. 6. Generate data model. 7. Generate API contracts. 8. Generate risk register. 9. Cre...

## 12.8 `/hf-replan <feedback>`

Purpose: Regenerate the plan when the user is not satisfied. Inputs: ```text User feedback, constraints, stack changes, architecture preferences, rejected approach, or optimization target. ``` Actions: 1. Save feedback as atomic decision. 2. Read current active plan. 3. Generate new plan version....

## 12.9 `/hf-tasks`

Purpose: Generate atomic task graph. Actions: 1. Read atomic specs and active plan. 2. Create tasks. 3. Attach related spec IDs. 4. Attach acceptance criteria. 5. Attach dependencies. 6. Attach expected test types. 7. Write task graph. Outputs: ```text .hyperflow/tasks.json .hyperflow/task-dag.mm...

## 12.10 `/hf-testmap`

Purpose: Select language-aware test stack. Actions: 1. Detect project language and framework. 2. If stack cannot be detected, ask user for main stack. 3. Detect existing test dependencies. 4. Select unit, integration, BDD, property/fuzz, coverage, lint, and typecheck tools. 5. Ask dependency ques...

## 12.11 `/hf-implement [task-id]`

Purpose: Implement one task. Actions: 1. Resolve task. 2. Load related atomic specs. 3. Generate test first. 4. Run targeted test and confirm failure. 5. Implement minimal code. 6. Run targeted test and confirm pass. 7. Run related tests. 8. Update task status. 9. Update handoff. Acceptance crite...

## 12.12 `/hf-next`

Purpose: Implement next unblocked task. Equivalent to: ```text /hf-implement next ``` Acceptance criteria: - Selects task according to priority, dependencies, risk, and testability. ---

## 12.13 `/hf-loop`

Purpose: Continue workflow until next checkpoint or blocker. Actions: 1. Read state. 2. Determine next legal action. 3. Execute phase-specific workflow. 4. Stop at checkpoint, blocker, destructive action, dependency installation, re-planning need, or repair limit. Acceptance criteria: - Does not ...

## 12.14 `/hf-verify`

Purpose: Run full quality gates. Actions: 1. Run lint. 2. Run typecheck. 3. Run unit tests. 4. Run integration tests. 5. Run BDD tests if configured. 6. Run coverage. 7. Run fuzz/property smoke tests. 8. Run ablation checks. 9. Run security review. 10. Run spec drift detection. 11. Run behavior d...

## 12.15 `/hf-fuzz [mode]`

Purpose: Run fuzz/property testing. Modes: ```text smoke targeted deep ``` Acceptance criteria: - Smoke mode is bounded and fast. - Deep mode requires explicit approval. - Fuzz failures are reproducible where possible. ---

## 12.16 `/hf-ablate [target]`

Purpose: Run ablation/mutation checks. Actions: 1. Select critical behavior. 2. Apply temporary mutation or removal. 3. Run targeted tests. 4. Confirm tests fail as expected. 5. Restore code. 6. Report sensitivity. Acceptance criteria: - Code is restored after ablation. - Tests must fail when cri...

## 12.17 `/hf-review`

Purpose: Run independent review. Checks: 1. Spec compliance. 2. Test quality. 3. Security. 4. Maintainability. 5. Architecture consistency. 6. Overengineering. 7. Missing edge cases. 8. Behavior drift for refactors. 9. Regression quality for bugfixes. Acceptance criteria: - Review is read-only by...

## 12.18 `/hf-ship`

Purpose: Prepare release artifacts. Actions: 1. Confirm quality gates. 2. Generate CI config. 3. Generate release notes. 4. Generate rollback plan. 5. Generate migration checklist. 6. Generate observability checklist. Acceptance criteria: - Failing required gates block ship readiness. - Productio...

## 12.19 `/hf-status`

Purpose: Show workflow status. Output: ```text Current phase Current active plan Current task Completed tasks Blocked tasks Unresolved questions Recent decisions Quality gate status Next recommended action ``` Acceptance criteria: - Status can be shown at any time. - Status is derived from `.hype...

## 12.20 `/hf-handoff`

Purpose: Generate compact continuation summary. Output: ```text .hyperflow/handoff.md ``` Acceptance criteria: - Handoff includes phase, active plan, decisions, completed tasks, pending tasks, changed files, test commands, known failures, and next action. - Handoff is sufficient for a fresh AI se...

## 12.21 `/hf-reset`

Purpose: Reset workflow state. Modes: ```text soft task full ``` Acceptance criteria: - Soft reset clears transient logs. - Task reset resets current task only. - Full reset requires explicit approval. ---

## 13. Skills: detailed requirements

No prose content extracted.

## 13.1 Product/spec skills

No prose content extracted.

## `prd-normalizer`

Converts raw user intent into structured product requirements. Must produce: ```text Problem Users Goals Functional requirements Non-functional requirements Constraints Non-goals Assumptions ```

## `prd-atomizer`

Breaks complete PRD documents into atomic specs, questions, and decisions. Must produce: ```text Atomic spec candidates Atomic question candidates Atomic decision candidates PRD source mapping Requirement IDs Traceability links ```

## `requirements-interviewer`

Generates clarification questions. Rules: ```text Ask only blocking questions. Limit to seven questions per round. Explain what each question blocks. Record answered questions as decisions. ```

## `acceptance-criteria-writer`

Produces verifiable acceptance criteria. Supported formats: ```text Given/When/Then EARS-style requirements Measurable checklist criteria ```

## `edge-case-enumerator`

Finds failure modes. Categories: ```text Invalid input Empty state Permission boundary Race condition External service failure Network failure Concurrency Idempotency Time/date issue Localization issue Migration issue ```

## `ears-spec-writer`

Writes clear requirements in EARS-like style. Example: ```text WHEN a user submits invalid credentials, THE SYSTEM SHALL return a generic authentication error. ```

## `gherkin-writer`

Writes BDD feature scenarios. Rules: ```text Use for user-facing behavior. Avoid internal implementation details. Keep scenarios independent. ```

## `stack-questionnaire`

Asks stack questions when the repository does not reveal a stack. Required questions: ```text Primary language Backend framework Frontend framework Runtime Package manager Database API style Deployment target Testing preference if any ```

## `dependency-questionnaire`

Asks dependency questions based on specs and stack. Examples: ```text Authentication library ORM/database client Validation library Queue/background job system Payment provider Email provider Object storage Observability tools ``` ---

## 13.2 Architecture skills

No prose content extracted.

## `architecture-planner`

Produces minimal architecture. Must include: ```text Modules Boundaries Public interfaces Data flow Failure modes Deployment assumptions ```

## `replanning-strategist`

Regenerates plans from user feedback. Must include: ```text Previous plan summary User dissatisfaction or new constraints Changed assumptions New plan Plan comparison Migration from old plan to new plan ```

## `dependency-mapper`

Finds internal and external dependencies. Must output: ```text Dependency graph Blocked tasks Parallelizable tasks Risky dependencies ```

## `api-contract-designer`

Creates API contracts. Supported outputs: ```text OpenAPI GraphQL schema Protobuf JSON schema TypeScript interfaces Python protocols ```

## `data-model-designer`

Creates data model and migration plan. Must include: ```text Entities Fields Indexes Constraints Migration notes Rollback notes ``` ---

## 13.3 Task planning skills

No prose content extracted.

## `task-dag-builder`

Generates task graph. Each task must be: ```text Small Testable Independently reviewable Dependency-aware Mapped to atomic spec IDs Mapped to acceptance criteria Mapped to expected tests ``` ---

## 13.4 Testing skills

No prose content extracted.

## `test-library-selector`

Selects testing tools dynamically. Decision order: ```text 1. Existing repo conventions 2. Existing dependencies 3. User-declared stack 4. Framework defaults 5. Minimal ecosystem standard 6. User override ```

## `aat-test-writer`

Enforces Arrange/Act/Assert. Rules: ```text Arrange: setup fixtures and inputs. Act: perform one operation. Assert: verify behavior. Avoid multiple unrelated acts. ```

## `bdd-test-writer`

Writes BDD tests. Rules: ```text BDD validates user-observable behavior. Step definitions should reuse test utilities. Step definitions should not contain business logic. ```

## `regression-test-writer`

Writes bugfix regression tests. Rules: ```text Reproduce the bug first. Assert the corrected behavior. Keep regression tests focused. Link test to bug spec ID. ```

## `characterization-test-writer`

Writes behavior-preserving tests before refactors. Rules: ```text Capture current intended behavior. Avoid asserting accidental implementation details. Use before refactor changes. ```

## `fixture-factory`

Creates fixtures and factories. Rules: ```text Deterministic by default. Random only for property/fuzz tests. Avoid global mutable fixture state. ```

## `property-test-generator`

Generates invariant-based tests. Examples: ```text Serialization round trips Idempotency Validation boundaries Authorization invariants Ordering invariants ```

## `fuzz-harness-writer`

Generates fuzz harnesses. Modes: ```text smoke targeted deep ```

## `ablation-test-planner`

Plans behavior-removal tests. Targets: ```text Auth checks Tenant filters Input validation Password hashing 2FA verification Payment amount validation Idempotency checks Permission policies ```

## `mutation-sensitivity-checker`

Checks whether tests detect behavior changes. Purpose: ```text Coverage says code executed. Mutation sensitivity says tests actually care about behavior. ``` ---

## 13.5 Implementation skills

No prose content extracted.

## `tdd-red-green-refactor`

Enforces TDD loop: ```text 1. Write failing test. 2. Confirm failure. 3. Write minimal code. 4. Confirm pass. 5. Refactor. 6. Confirm pass again. ```

## `minimal-diff-editor`

Prevents broad AI rewrites. Rules: ```text Prefer local patches. Do not reformat unrelated files. Preserve public APIs unless required. Explain every modified file. ``` ---

## 13.6 Quality/security skills

No prose content extracted.

## `secure-code-review`

Checks: ```text Authentication Authorization Input validation Injection Secrets Logging File handling SSRF Unsafe deserialization Dependency risks Crypto misuse ```

## `observability-planner`

Adds minimal observability. Checks: ```text Logs Metrics Traces Health checks Correlation IDs Failure visibility ```

## `ci-gate-designer`

Generates CI quality gates. Typical gates: ```text install lint typecheck unit integration bdd coverage fuzz smoke security scan build ```

## `release-checklist-writer`

Creates release checklist. Includes: ```text Migrations Environment variables Rollback Observability Known limitations Manual QA ``` ---

## 13.7 Token efficiency skills

No prose content extracted.

## `context-budgeter`

Selects minimum context for the current action. Rules: ```text Prefer relevant atomic specs over all specs. Prefer active plan sections over all plans. Prefer diffs over full files. Prefer failure summaries over raw logs. Prefer task-specific files over whole repo. ```

## `failure-log-compressor`

Compresses noisy logs. Output: ```text Failing command Failing files Failing assertions Likely root cause Suggested next action ```

## `handoff-writer`

Writes compact continuation state. Must update after: ```text Every phase Every completed task Every blocker Before context exhaustion Before session end ``` ---

## 14. Plugin modules: detailed requirements

No prose content extracted.

## 14.1 `hyperflow-core.ts`

Purpose: Main workflow state machine. Responsibilities: 1. Read and validate state. 2. Enforce legal transitions. 3. Track current phase. 4. Track current task. 5. Track active plan. 6. Track gate status. 7. Prevent illegal jumps. 8. Enforce atomic artifact structure. 9. Trigger stack prompting w...

## 14.2 `hyperflow-router.ts`

Purpose: Route commands to agents. Routing table: ```text /hf-init → hyper-conductor /hf-load-prd → prd-ingestor /hf-spec → spec-architect /hf-bugfix → spec-architect + build-engineer /hf-refactor → spec-architect + build-engineer /hf-clarify → product-interviewer /hf-plan → planning-master /hf-r...

## 14.3 `hyperflow-context.ts`

Purpose: Token efficiency layer. Responsibilities: 1. Build phase-specific context packs. 2. Exclude raw logs from prompt. 3. Include only relevant files. 4. Summarize stale context. 5. Deduplicate repeated artifacts. 6. Select atomic specs by task relation. 7. Select decisions by relevance. Cont...

## 14.4 `hyperflow-permissions.ts`

Purpose: Phase-aware permission policy. Policy: ```text Spec phase: edit .hyperflow only no application code edits no destructive bash PRD ingestion phase: read provided PRD edit .hyperflow only no application code edits Plan phase: edit .hyperflow only read app code no app code edits Re-plan pha...

## 14.5 `hyperflow-checkpoints.ts`

Purpose: Human approval gate. Required approvals: ```text Accept atomic specs Accept architecture plan Activate re-planned plan Install dependency Run migration Modify security-critical code Delete files Commit changes Deploy Allow behavior change during refactor ``` ---

## 14.6 `hyperflow-telemetry.ts`

Purpose: Measure workflow performance. Metrics: ```text Phase duration PRD sections atomized Atomic specs created Questions resolved Decisions recorded Plan versions generated Tasks completed Repair loops per task Tests generated Tests passed Coverage Fuzz failures Ablation sensitivity Approximat...

## 15. Tools: detailed requirements

No prose content extracted.

## 15.1 Detection tools

No prose content extracted.

## `hf_detect_stack`

Detects: ```text Languages Frameworks Package managers Test runners Build tools Linters Formatters Typecheckers CI provider Container tooling Database tooling ``` Output example: ```json { "status": "detected", "languages": ["typescript"], "frameworks": ["react", "vite"], "packageManager": "bun",...

## `hf_prompt_for_stack`

Asks for stack when detection fails. Required fields: ```text Primary language Backend framework Frontend framework Runtime Package manager Database API style Deployment target Testing preference ```

## `hf_detect_project_conventions`

Detects: ```text Naming conventions Folder structure Import style Test file naming Fixture patterns API patterns Architecture conventions ``` ---

## 15.2 State tools

No prose content extracted.

## `hf_read_state`

Reads `.hyperflow/state.json`.

## `hf_write_state`

Writes `.hyperflow/state.json`.

## `hf_update_task`

Updates task status. Allowed statuses: ```text pending in_progress blocked failed passed skipped ``` ---

## 15.3 PRD/spec tools

No prose content extracted.

## `hf_ingest_prd`

Reads user-provided PRD document path. Outputs: ```text .hyperflow/prd/source.md .hyperflow/prd/index.json .hyperflow/prd/extracted-summary.md ```

## `hf_atomize_prd`

Breaks PRD into atomic artifacts. Outputs: ```text .hyperflow/specs/SPEC-*.md .hyperflow/questions/Q-*.md .hyperflow/decisions/DEC-*.md ```

## `hf_write_atomic_spec`

Writes one atomic spec file. Spec schema: ```yaml id: SPEC-0001 title: Tenant-scoped project listing type: feature source: docs/product-prd.md#section-4 status: draft related_decisions: [] related_questions: [] acceptance_criteria: [] edge_cases: [] ```

## `hf_write_atomic_question`

Writes one atomic question file. Question schema: ```yaml id: Q-0001 title: Which database should be used? status: unresolved blocks: - PLAN-0001 - SPEC-0003 reason: The data model and migration tooling depend on this decision. answer: null resolved_by: null ```

## `hf_write_atomic_decision`

Writes one atomic decision file. Decision schema: ```yaml id: DEC-0001 title: Use PostgreSQL as primary database status: accepted context: The app requires relational multi-tenant data. decision: Use PostgreSQL. consequences: - Migrations are required. - Tenant indexes must be designed. related_s...

## `hf_resolve_question`

Marks a question resolved and links it to a decision.

## `hf_validate_specs`

Checks: ```text Each spec has title Each spec has type Each spec has acceptance criteria or reason why not Each spec has status Open questions are separated Decisions are linked where relevant ``` ---

## 15.4 Planning tools

No prose content extracted.

## `hf_write_plan`

Writes: ```text .hyperflow/plans/PLAN-*.md .hyperflow/architecture/ARCH-*.md .hyperflow/contracts/* ```

## `hf_validate_plan`

Checks: ```text Plan maps to atomic specs Risks listed Dependencies listed Architecture minimal Test strategy possible No obvious missing data/API layer No unresolved stack question remains ```

## `hf_activate_plan`

Activates selected plan: ```text .hyperflow/active-plan.md ``` ---

## 15.5 Task tools

No prose content extracted.

## `hf_write_tasks`

Writes `.hyperflow/tasks.json`. Task schema: ```json { "id": "HF-001", "title": "Implement email validation", "description": "Validate user email before registration.", "type": "implementation", "priority": "high", "dependsOn": [], "relatedSpecs": ["SPEC-0001"], "relatedDecisions": ["DEC-0002"], ...

## `hf_next_task`

Selects next task by: ```text Unblocked status Priority Dependency count Risk Testability ``` ---

## 15.6 Testing tools

No prose content extracted.

## `hf_select_tests`

Selects test libraries. Output example: ```json { "unit": "vitest", "component": "@testing-library/react", "bdd": "cucumber-js", "property": "fast-check", "coverage": "vitest coverage", "commands": { "unit": "bunx vitest run", "coverage": "bunx vitest run --coverage", "property": "bunx vitest run...

## `hf_generate_test_command`

Generates targeted command for a task.

## `hf_run_tests`

Runs tests and saves logs.

## `hf_parse_failures`

Compresses failure logs into actionable summaries. ---

## 15.7 Fuzz tools

No prose content extracted.

## `hf_run_fuzz`

Modes: ```text smoke targeted deep ``` Default limits: ```json { "smokeRuns": 100, "targetedRuns": 1000, "deepRuns": 10000, "timeoutSeconds": 60 } ``` ---

## 15.8 Ablation tools

No prose content extracted.

## `hf_run_ablation`

Workflow: ```text Create temporary patch Disable selected behavior Run targeted tests Record whether tests fail Restore original code ``` Output example: ```json { "ok": true, "target": "auth.validatePassword", "ablation": "return true", "testsFailedAsExpected": true, "meaningfulCoverage": true }...

## 15.9 Quality tools

No prose content extracted.

## `hf_detect_spec_drift`

Checks: ```text Task implemented but atomic spec not satisfied Code adds behavior not in specs Tests assert behavior absent from specs API contract mismatch ```

## `hf_detect_behavior_drift`

Checks behavior changes during refactors. Used by: ```text /hf-refactor /hf-review /hf-verify ```

## `hf_score_quality`

Output example: ```json { "overall": 91, "specCompliance": 95, "testQuality": 88, "coverage": 90, "security": 92, "maintainability": 89, "fuzzResilience": 85, "ablationSensitivity": 90, "behaviorDrift": 0 } ``` ---

## 15.10 Release tools

No prose content extracted.

## `hf_generate_ci`

Generates CI files.

## `hf_generate_release_notes`

Writes `.hyperflow/release.md`.

## `hf_handoff`

Writes `.hyperflow/handoff.md`. ---

## 16. Dynamic testing library selection

HyperFlow must never hardcode one testing library globally.

## 16.1 Selection rules

1. Prefer existing project test framework. 2. Prefer native ecosystem tools. 3. Prefer user-declared stack when repository is empty. 4. Prefer minimal dependency additions. 5. Separate unit, integration, BDD, property/fuzz, and coverage tools. 6. Ask before installing anything. 7. Generate comman...

## 16.2 Language matrix

| Ecosystem | Unit / integration | BDD | Property / fuzz | Coverage | Default policy | |---|---|---|---|---|---| | TypeScript + Vite | Vitest | Cucumber.js | fast-check | Vitest coverage / c8 | Prefer Vitest | | TypeScript + Next.js | Jest or Vitest | Cucumber.js / Playwright BDD | fast-check | J...

## 17. Quality gates

Default quality gates: ```json { "gates": { "stackKnown": { "required": true }, "specsAtomic": { "required": true }, "openQuestionsResolved": { "required": true }, "planApproved": { "required": true }, "tasksAtomic": { "required": true }, "testsExist": { "required": true }, "unitTestsPass": { "re...

## 18. State model

No prose content extracted.

## 18.1 `.hyperflow/state.json`

Schema: ```json { "version": 1, "phase": "INITIALIZED", "createdAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z", "project": { "name": "example-project", "root": ".", "languages": [], "frameworks": [], "packageManager": null, "ci": null, "stackStatus": "unknown" }, "active...

## 18.2 `.hyperflow/specs/SPEC-*.md`

Schema: ```yaml id: SPEC-0001 title: Example spec type: feature | bugfix | refactor | constraint | non_goal | quality status: draft | confirmed | implemented | verified source: null related_questions: [] related_decisions: [] acceptance_criteria: [] edge_cases: [] ```

## 18.3 `.hyperflow/questions/Q-*.md`

Schema: ```yaml id: Q-0001 title: Example question status: unresolved | resolved | deferred blocks: [] reason: null answer: null resolved_by: null ```

## 18.4 `.hyperflow/decisions/DEC-*.md`

Schema: ```yaml id: DEC-0001 title: Example decision status: proposed | accepted | rejected | superseded context: null decision: null consequences: [] related_specs: [] resolved_questions: [] supersedes: [] ```

## 18.5 `.hyperflow/tasks.json`

Schema: ```json { "version": 1, "tasks": [], "blocked": [], "completed": [] } ```

## 18.6 `.hyperflow/test-map.json`

Schema: ```json { "version": 1, "language": null, "framework": null, "packageManager": null, "unit": null, "integration": null, "bdd": null, "property": null, "fuzz": null, "coverage": null, "lint": null, "typecheck": null, "commands": {}, "missingDependencies": [] } ```

## 18.7 `.hyperflow/quality-report.json`

Schema: ```json { "version": 1, "overall": null, "gates": [], "failures": [], "warnings": [], "recommendations": [], "logs": {}, "generatedAt": null } ``` ---

## 19. Permissions and safety requirements

No prose content extracted.

## 19.1 Default permissions

```text Read: allowed Edit: ask by default Bash: ask by default Dependency install: ask File deletion: ask Migration: ask Commit: ask Deploy: deny by default ```

## 19.2 Phase-specific safety

PRD ingestion phase: ```text Can read provided PRD. Can edit .hyperflow only. Cannot edit application code. ``` Spec phase: ```text Can edit .hyperflow only. Cannot edit application code. Cannot run destructive bash. ``` Planning phase: ```text Can read application code. Can edit .hyperflow only....

## 20. Token efficiency requirements

HyperFlow must reduce token waste through: 1. Persistent state files. 2. Compact handoff summaries. 3. Phase-specific context packs. 4. Atomic spec selection. 5. Atomic decision selection. 6. Diff-based reasoning. 7. Targeted file selection. 8. Failure-log compression. 9. Avoiding full repo conte...

## 20.1 Context budget rules

PRD ingestion phase: ```text Include PRD document chunks and extraction summaries. Do not include full codebase unless stack detection requires it. ``` Spec phase: ```text Include PRD snippet, relevant specs, related questions, and related decisions. Do not include full codebase. ``` Plan phase: ...

## 21. Packaging requirements

No prose content extracted.

## 21.1 Package commands

```bash bunx opencode-hyperflow install bunx opencode-hyperflow doctor bunx opencode-hyperflow init bunx opencode-hyperflow status bunx opencode-hyperflow export ```

## 21.2 Installer behavior

Installer must: 1. Verify repository root. 2. Detect OpenCode configuration. 3. Create `.opencode/` subdirectories. 4. Copy agents. 5. Copy commands. 6. Copy skills. 7. Copy tools. 8. Copy plugins. 9. Create `.hyperflow/`. 10. Create atomic artifact folders. 11. Merge OpenCode config safely. 12. ...

## 21.3 Installer acceptance criteria

- Install is idempotent. - Existing user files are not overwritten without backup or approval. - Config merge preserves user settings. - Doctor reports missing dependencies clearly. ---

## 22. Doctor requirements

`opencode-hyperflow doctor` must check: ```text OpenCode installed .opencode exists commands installed agents installed skills installed tools installed plugins registered .hyperflow exists .hyperflow/specs exists .hyperflow/questions exists .hyperflow/decisions exists .hyperflow/plans exists sta...

## 23. MVP scope

No prose content extracted.

## 23.1 MVP v0.1

Agents: ```text hyper-conductor spec-architect prd-ingestor planning-master test-strategist build-engineer review-sentinel context-steward ``` Commands: ```text /hf-init /hf-load-prd /hf-spec /hf-plan /hf-replan /hf-tasks /hf-testmap /hf-implement /hf-verify /hf-handoff ``` Tools: ```text hf_dete...

## 23.2 v0.2

Add: ```text /hf-bugfix /hf-refactor BDD Coverage Security review CI generation Regression tests Characterization tests ```

## 23.3 v0.3

Add: ```text Property/fuzz tests Ablation checks Spec drift detector Behavior drift detector Quality scoring ```

## 23.4 v1.0

Add: ```text Parallel task execution Browser automation Multi-repo support Release automation Telemetry dashboard Advanced re-planning comparison AST-aware ablation ``` ---

## 24. Success metrics

No prose content extracted.

## 24.1 Speed metrics

1. Time from PRD to atomic specs. 2. Time from imported PRD to task graph. 3. Time from spec to task graph. 4. Time per implemented task. 5. Number of repair loops per task. 6. Time from PRD to verified implementation. 7. Time saved by reusing handoff summaries.

## 24.2 Quality metrics

1. Test pass rate. 2. Coverage percentage. 3. Mutation/ablation sensitivity. 4. Number of spec drift findings. 5. Number of behavior drift findings in refactors. 6. Security findings per feature. 7. Post-release defect rate. 8. Regression recurrence rate after bugfixes.

## 24.3 Token efficiency metrics

1. Approximate tokens per phase. 2. Approximate tokens per completed task. 3. Number of compressed logs. 4. Number of context pack loads. 5. Handoff reuse success rate. 6. Average number of atomic specs loaded per task.

## 24.4 Adoption metrics

1. Number of projects initialized. 2. Number of completed HyperFlow cycles. 3. Number of PRDs ingested. 4. Number of plan versions generated. 5. Number of commands used per project. 6. Drop-off phase. 7. User override frequency. ---

## 25. Risks and mitigations

No prose content extracted.

## Risk 1: AI generates incorrect specs

Mitigation: ```text Require spec approval. Separate open questions from confirmed requirements. Use acceptance criteria validation. Store specs atomically for review. ```

## Risk 2: AI atomizes PRD incorrectly

Mitigation: ```text Maintain PRD source index. Map each atomic spec to source section. Allow user correction. Validate coverage of PRD sections. ```

## Risk 3: AI writes weak tests

Mitigation: ```text Enforce AAT. Use ablation/mutation checks. Use independent review agent. ```

## Risk 4: AI over-edits code

Mitigation: ```text Use minimal-diff-editor skill. Use task-scoped implementation. Use diff review. ```

## Risk 5: Dependency sprawl

Mitigation: ```text Prefer existing dependencies. Ask before installing. Use minimal ecosystem defaults. Record dependency decisions atomically. ```

## Risk 6: Token bloat

Mitigation: ```text Use context packs. Use atomic spec selection. Use handoff summaries. Compress logs. Use task-specific file loading. ```

## Risk 7: Unsafe commands

Mitigation: ```text Phase-aware permissions. Approval checkpoints. Deny production deployment by default. ```

## Risk 8: Existing project incompatibility

Mitigation: ```text Detect conventions. Use adapters. Allow user overrides. Start with read-only analysis. ```

## Risk 9: Empty repository has no identifiable stack

Mitigation: ```text Ask stack questions. Record stack decisions. Ask dependency questions based on specs. Do not plan or select tests until stack is known. ```

## Risk 10: User dislikes generated plan

Mitigation: ```text Use planning-master as primary agent. Provide /hf-replan. Preserve plan versions. Record re-planning feedback as decisions. ``` ---

## 26. Open questions

1. Should the addon ship as a Bun-first package, npm package, or both? 2. Should `.hyperflow/` artifacts be committed by default? 3. Should the addon include a built-in lightweight UI for status? 4. Should deep fuzzing be integrated into CI by default or opt-in only? 5. Should ablation use AST-aw...

## 27. Final acceptance criteria for v1.0

OpenCode HyperFlow v1.0 is successful when: 1. A user can install it with one command. 2. A user can run `/hf-init` and get valid project detection or stack questions. 3. A user can run `/hf-load-prd` and have a complete PRD document broken into atomic specs, questions, and decisions. 4. A user c...

## 28. Product principle summary

OpenCode HyperFlow should feel like a disciplined engineering team compressed into an addon: ```text PRDIngestor turns documents into atomic artifacts. SpecArchitect clarifies what to build. ProductInterviewer resolves ambiguity. PlanningMaster decides and revises how to build it. TaskSlicer make...
