> **Historical record — superseded.** This plan describes work as it was planned and recorded in May 2026.
> It is superseded by the v1.0 change plan in [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md),
> which reflects the project's real state. The checkboxes below record what was claimed at the time, not what shipped.
# OpenCode HyperFlow Deep Implementation Plan

## TL;DR
> **Summary**: Build `opencode-hyperflow` from this planning-only repo into a schema-first OpenCode addon package with safe installer, deterministic `.hyperflow` state, installed `.opencode` assets, staged workflow commands, quality gates, and release packaging. Start with a thin but real vertical slice before expanding to v0.2/v0.3/v1.0 capabilities.
> **Deliverables**:
> - TypeScript package and CLI executable installable through npm-compatible tooling and invokable through `npx`/`bunx`.
> - Versioned schemas, migration engine, deterministic artifact IDs, workflow kernel, permission/checkpoint model.
> - Installer/doctor with dry-run, idempotency, conflict backup/refusal, partial-install recovery, and fixture coverage.
> - Full explicit installed PRD asset inventory: 21 commands, 16 agents, 34 skills, 36 tool files, 6 plugins, staged from scaffolded to functional.
> - MVP workflow: `/hf-init` → `/hf-load-prd` or `/hf-spec` → `/hf-clarify` → `/hf-plan` → `/hf-tasks` → `/hf-testmap` → `/hf-implement` → `/hf-verify` → `/hf-handoff`.
> - Later staged workflows: bugfix/refactor, BDD/coverage/security/CI, fuzz/ablation/drift/quality scoring, parallel/browser/multi-repo/release/telemetry.
> **Effort**: XL
> **Parallel**: YES - 6 waves
> **Critical Path**: Task 1 → Task 2 → Task 3 → Task 4 → Task 5 → Task 8 → Task 10 → Task 13 → Task 14 → Task 20

## Context

### Original Request
User asked: "Create a deep plan" and "Reread the prd and create an extensive plan" based on `opencode_hyperflow_complete_prd.md`.

### Interview Summary
- No user interview was needed because the request explicitly names the PRD as the source of truth and asks for a plan.
- The PRD is Architecture-tier: it spans packaging, OpenCode extension assets, stateful workflow orchestration, command routing, agents, skills, deterministic tools, plugins, quality gates, safety approvals, release artifacts, and long-term v1.0 features.
- Current repository is planning-only: no source package, package manifest, tests, CI, `.opencode`, or `.hyperflow` implementation files exist yet.

### Research Summary
- Repo survey: current root contains `opencode_hyperflow_complete_prd.md`, `IMPLEMENTATION_PLAN.md`, `.sisyphus/`; `.sisyphus/plans/` exists and was empty before this plan.
- Test survey: no `package.json`, no lockfile, no `src/`, no `tests/`, no test configs, no CI, no runnable lint/typecheck/build/test scripts.
- PRD reread: required installed structure is `.opencode/{agents,commands,skills,tools,plugins}` plus `.hyperflow/` artifacts; persistent state model and quality gates are specified.
- Oracle: build schema-first; use deterministic TypeScript tools; `.hyperflow` is durable project state; `.opencode` assets are replaceable templates; never silently overwrite user files; version every durable artifact; do not rely on symlinks for active plan.
- Metis: make a decision ledger explicit, treat this as repo-bootstrap + architecture + staged delivery, include greenfield scaffolding, OpenCode contract verification, artifact ownership, conflict policy, exact commands, fixture-based QA, and staged inventory matrix.

### Metis Review (gaps addressed)
- Added explicit default decisions for package runtime, distribution, `.hyperflow` ownership, telemetry, active plan mirror, and MVP scope.
- Added a dedicated OpenCode contract verification task before coding extension-specific behavior.
- Added fixture names and agent-executable QA commands for happy/failure paths.
- Added full staged inventory matrices for commands, agents, skills, tools, and plugins.
- Added guardrails against fake completeness: scaffolded assets are not considered functional until fixture-tested.

## Decision Ledger

### Resolved Defaults for This Plan
| Decision | Default | Rationale |
|---|---|---|
| Runtime | Node.js 20+ TypeScript package | Stable npm ecosystem; TypeScript matches PRD tool filenames (`*.ts`) and OpenCode template tooling. |
| Package manager for development | npm | Ubiquitous CI baseline; package remains invokable by `npx` and `bunx`. |
| Distribution | npm-compatible package named `opencode-hyperflow` with `bin` entry | PRD package commands include `bunx opencode-hyperflow ...`; npm package supports both npm and Bun runners. |
| Schema library | Zod + generated JSON Schema where needed | Gives runtime validation and TypeScript inference; JSON Schema enables fixture/doctor validation. |
| Test runner for addon package | Vitest | Fast TypeScript unit/integration tests; no dependency on target-project test frameworks. |
| CLI implementation | Compiled TypeScript CLI under `dist/cli.js` | Supports exact QA commands and package `bin`. |
| `.hyperflow/active-plan.md` | Generated readable mirror, not symlink | Avoids Windows/symlink brittleness; canonical active ID lives in `state.json`. |
| `.hyperflow` telemetry | Local-only, disabled/no-op by default | PRD forbids external proprietary state storage by default. |
| MVP scope | Fully implement v0.1 workflow; scaffold all PRD assets with explicit status metadata | Avoids fake v1.0 completeness while validating whole inventory early. |
| OpenCode contract | Verify with docs/fixtures before implementing asset format details | Avoids hardcoding unvalidated extension API assumptions. |
| Tool inventory count | 36 tool files from the explicit installed file list | PRD prose/doctor example mention 34 in places, but `opencode_hyperflow_complete_prd.md:638-674` explicitly enumerates 36 tool filenames; implementation and doctor must follow the explicit file list and document the PRD count discrepancy. |

### Explicit Non-Decisions / Future Gates
- Actual deployment automation remains excluded until v1.0 and remains approval-gated.
- Non-markdown PRD ingestion is excluded until v1.0 decision; markdown/text only before then.
- Deep fuzzing in CI is opt-in; smoke property/fuzz checks only by default.
- AST-aware ablation is v1.0; patch-based ablation ships first after restore guards.

## Work Objectives

### Core Objective
Create a production-grade implementation path for OpenCode HyperFlow that starts from an empty package and delivers an installable, safe, stateful OpenCode workflow addon matching the PRD in staged increments.

### Deliverables
- Repository bootstrap: `package.json`, TypeScript config, lint/test/build scripts, source layout, fixture layout, CI.
- Core architecture: schemas, artifact repository, migration engine, state machine, workflow kernel, approval/checkpoint policy, permissions, audit log.
- Installer/doctor: dry-run, idempotence, conflict detection, backup/restore, partial-install recovery, OpenCode asset installation, `.hyperflow` init.
- Asset generation: all commands, agents, skills, tools, plugins installed from templates with status metadata.
- Functional workflows by stage: Foundation, MVP v0.1, v0.2, v0.3, v1.0.
- Tests and evidence: fixture integration tests, CLI snapshot tests, schema migration tests, safety tests, workflow smoke tests.
- Documentation and release packaging.

### Definition of Done (verifiable conditions with commands)
- `npm install` exits 0.
- `npm run typecheck` exits 0.
- `npm run lint` exits 0.
- `npm test` exits 0.
- `npm run build` exits 0 and creates `dist/cli.js`.
- `node dist/cli.js doctor --target ./fixtures/empty-project --json` exits 0 and reports actionable diagnostics.
- `node dist/cli.js install --dry-run --target ./fixtures/empty-project` exits 0 and writes no files.
- `node dist/cli.js install --target ./fixtures/empty-project` exits 0 and creates expected `.opencode/` and `.hyperflow/` artifacts.
- Re-running install on the same fixture exits 0 with no unexpected diff.
- Conflict fixture refuses overwrite by default and writes a clear conflict report.
- Full MVP fixture workflow produces `.hyperflow/state.json`, specs/questions/decisions, plan, task graph, test map, quality report, and handoff.

### Must Have
- Schema-first implementation and validation before workflows.
- Deterministic IDs and filename-ID consistency validation.
- Versioned durable artifacts and migration tests from first release.
- Installer never silently overwrites non-identical user files.
- Commands route through a central workflow kernel that enforces phase, blockers, approvals, and next action.
- All app-code mutation workflows require valid specs, task, test expectations, phase permission, and approval gates.
- Target-project dependency installation is never automatic.

### Must NOT Have
- No fake v1.0: scaffolded assets must be marked scaffolded until functional and tested.
- No symlink-only active plan strategy.
- No external telemetry or data transfer by default.
- No manual-only acceptance criteria.
- No direct shell interpolation from PRD/user content.
- No bypassing unresolved blocking questions by guessing.

## Architecture Overview

### Module Boundaries
- `src/cli/`: CLI parser, command dispatch, JSON/text output modes.
- `src/core/`: schemas, state machine, phase transitions, artifact repository, ID allocator, locks, migrations, permissions, checkpoints, audit events.
- `src/installer/`: repo detection, OpenCode config detection, template install, conflict/backup/restore, uninstall/upgrade, doctor checks.
- `src/templates/`: source templates for `.opencode/agents`, commands, skills, tools, plugins.
- `src/adapters/`: stack detection, test command selection, package manager detection, ecosystem conventions.
- `src/workflows/`: functional command workflows backed by core kernel and deterministic tools.
- `src/tools/`: deterministic implementations for PRD-listed `hf_*` tools.
- `tests/`: unit, integration, fixture, migration, CLI snapshot tests.
- `fixtures/`: `empty-project`, `existing-opencode-project`, `conflicting-install-project`, `corrupt-hyperflow-state`, `typescript-vite-vitest`, `python-pytest`, `go-module`, `rust-cargo`, `mvp-workflow-project`.

### Durable State Ownership
| Artifact | Ownership | Versioned | Migration policy |
|---|---|---:|---|
| `.hyperflow/state.json` | Generated canonical state | YES | Auto-migrate only after backup; refuse irreversible migration without approval. |
| `.hyperflow/specs/*.md` | User-reviewable generated artifacts | YES frontmatter | Preserve user edits; migrations update frontmatter only with backup. |
| `.hyperflow/questions/*.md` | User-reviewable generated artifacts | YES frontmatter | Preserve answers; link decisions on resolve. |
| `.hyperflow/decisions/*.md` | User-reviewable canonical decisions | YES frontmatter | Append/supersede, never silently rewrite accepted decisions. |
| `.hyperflow/plans/*.md` | Generated/user-reviewable plan versions | YES frontmatter | Immutable once activated; new version for replan. |
| `.hyperflow/active-plan.md` | Generated mirror | NO canonical identity | Regenerate from `state.activePlanId`; never symlink-only. |
| `.hyperflow/tasks.json` | Generated task graph | YES | Back up before migration; validate dependencies. |
| `.hyperflow/test-map.json` | Generated/adapted | YES | Recompute allowed; preserve user overrides. |
| `.hyperflow/verification/*` | Ephemeral evidence/logs | NO/metadata | Rotatable; summarized in quality report. |
| `.opencode/**` installed assets | Managed templates unless user-modified | Template version marker | Conflict detect; backup/refuse by default. |

## Staged Inventory Matrix

### Commands
| Command | Stage | Status target |
|---|---|---|
| `/hf-init` | Foundation/MVP | Functional, tested |
| `/hf-load-prd` | MVP | Functional, tested |
| `/hf-spec` | MVP | Functional, tested |
| `/hf-clarify` | MVP | Functional, tested despite PRD MVP omission; required to unblock planning |
| `/hf-plan`, `/hf-replan` | MVP | Functional, tested |
| `/hf-tasks`, `/hf-testmap` | MVP | Functional, tested |
| `/hf-implement`, `/hf-next`, `/hf-loop` | MVP | Functional for one-task vertical slice; expanded later |
| `/hf-verify`, `/hf-review`, `/hf-handoff`, `/hf-status` | MVP/v0.2 | Basic in MVP, full by v0.2 |
| `/hf-bugfix`, `/hf-refactor` | v0.2 | Functional, tested |
| `/hf-ship` | v0.2/v1.0 | Artifact generation in v0.2; approval-gated automation in v1.0 |
| `/hf-fuzz`, `/hf-ablate` | v0.3 | Functional, tested |
| `/hf-reset` | Foundation/v0.2 | Soft/task functional early; full reset approval-gated |

### Agents
| Agents | Stage | Status target |
|---|---|---|
| `hyper-conductor`, `spec-architect`, `prd-ingestor`, `planning-master`, `task-slicer`, `test-strategist`, `build-engineer`, `review-sentinel`, `context-steward` | MVP | Functional prompts with golden contract tests |
| `product-interviewer`, `bdd-writer`, `security-auditor`, `release-guardian` | v0.2 | Functional prompts with fixture evidence |
| `fuzz-smith`, `ablation-analyst` | v0.3 | Functional prompts/tools with bounded smoke tests |
| `docs-librarian` | v0.2/v1.0 | Functional only when docs fetching needed; otherwise scaffolded |

### Skills
| Skill family | Includes | Stage |
|---|---|---|
| Product/spec | `prd-normalizer`, `prd-atomizer`, `requirements-interviewer`, `acceptance-criteria-writer`, `edge-case-enumerator`, `ears-spec-writer`, `stack-questionnaire`, `dependency-questionnaire` | MVP |
| Architecture/task | `architecture-planner`, `replanning-strategist`, `dependency-mapper`, `api-contract-designer`, `data-model-designer`, `task-dag-builder` | MVP/v0.2 |
| Testing | `test-library-selector`, `aat-test-writer`, `gherkin-writer`, `bdd-test-writer`, `regression-test-writer`, `characterization-test-writer`, `fixture-factory` | MVP/v0.2 |
| Advanced quality | `property-test-generator`, `fuzz-harness-writer`, `ablation-test-planner`, `mutation-sensitivity-checker` | v0.3 |
| Implementation/quality/token/release | `tdd-red-green-refactor`, `minimal-diff-editor`, `secure-code-review`, `observability-planner`, `ci-gate-designer`, `release-checklist-writer`, `context-budgeter`, `failure-log-compressor`, `handoff-writer` | MVP/v0.2 |

### Tools and Plugins
| Group | Items | Stage |
|---|---|---|
| Detection/state/spec/planning/task/test basics | `hf_detect_stack`, `hf_prompt_for_stack`, `hf_detect_project_conventions`, `hf_read_state`, `hf_write_state`, `hf_update_task`, `hf_ingest_prd`, `hf_atomize_prd`, `hf_write_atomic_spec`, `hf_write_atomic_question`, `hf_write_atomic_decision`, `hf_resolve_question`, `hf_validate_specs`, `hf_write_plan`, `hf_validate_plan`, `hf_activate_plan`, `hf_write_tasks`, `hf_next_task`, `hf_select_tests`, `hf_generate_test_command`, `hf_run_tests`, `hf_parse_failures`, `hf_compact_context`, `hf_handoff`, `hf_doctor` | Foundation/MVP |
| v0.2 quality/release | `hf_run_lint`, `hf_run_typecheck`, `hf_run_coverage`, `hf_run_bdd`, `hf_generate_ci`, `hf_generate_release_notes` | v0.2 |
| v0.3 advanced quality | `hf_run_fuzz`, `hf_run_ablation`, `hf_score_quality`, `hf_detect_spec_drift`, `hf_detect_behavior_drift` | v0.3 |
| Plugins | `hyperflow-core`, `hyperflow-router`, `hyperflow-context`, `hyperflow-permissions`, `hyperflow-checkpoints`, `hyperflow-telemetry` | Scaffold Foundation, functional by MVP/v0.2 |

## Verification Strategy
> ZERO HUMAN INTERVENTION - all verification is agent-executed.
- Test decision: tests-after for package/bootstrap tasks; TDD for core behavior after test harness exists. Framework: Vitest for addon package; target-project frameworks selected dynamically by HyperFlow.
- QA policy: Every task has agent-executed happy and failure scenarios.
- Evidence: `.sisyphus/evidence/task-{N}-{slug}.{ext}`.
- Required fixture names: `fixtures/empty-project`, `fixtures/existing-opencode-project`, `fixtures/conflicting-install-project`, `fixtures/corrupt-hyperflow-state`, `fixtures/partial-install-project`, `fixtures/typescript-vite-vitest`, `fixtures/python-pytest`, `fixtures/go-module`, `fixtures/rust-cargo`, `fixtures/mvp-workflow-project`.

## Execution Strategy

### Parallel Execution Waves
Wave 1: Tasks 1-4 — OpenCode contract, package bootstrap, schemas, artifact repository.
Wave 2: Tasks 5-8 — installer, doctor, adapters, asset template inventory.
Wave 3: Tasks 9-14 — workflow kernel and MVP commands/workflows.
Wave 4: Tasks 15-18 — verification, bugfix/refactor, CI/security/BDD, advanced quality.
Wave 5: Tasks 19-21 — v1.0 capabilities, docs/release, hardening.
Wave 6: Final Verification Wave F1-F4.

### Dependency Matrix
| Task | Blocked by | Blocks |
|---:|---|---|
| 1 | none | 2,5,8 |
| 2 | none | 3,5,6,7 |
| 3 | 2 | 4,9,10,11,12,13,14,15 |
| 4 | 3 | 5,9,10,11,12,13 |
| 5 | 1,2,4 | 6,8,10 |
| 6 | 2,3,5 | 10,15,20 |
| 7 | 2,3 | 13,14,15 |
| 8 | 1,5 | 9,10,11,12 |
| 9 | 3,4,8 | 10-18 |
| 10 | 5,6,9 | 11-15 |
| 11 | 3,4,8,9 | 12,13,14 |
| 12 | 3,4,8,9,11 | 13,14 |
| 13 | 7,9,11,12 | 14,15 |
| 14 | 9,13 | 15,16 |
| 15 | 6,9,13,14 | 16-18,20 |
| 16 | 11,13,14,15 | 18 |
| 17 | 13,15 | 20 |
| 18 | 15,16,17 | 20 |
| 19 | 13,15,18 | 20 |
| 20 | all implementation tasks | 21, F1-F4 |
| 21 | 20 | F1-F4 |

### Agent Dispatch Summary
| Wave | Task count | Categories |
|---|---:|---|
| 1 | 4 | deep, quick |
| 2 | 4 | deep, quick |
| 3 | 6 | deep, unspecified-high |
| 4 | 4 | deep, unspecified-high |
| 5 | 3 | deep, writing |
| 6 | 4 | oracle, unspecified-high, deep |

## TODOs
> Implementation + Test = ONE task. Never separate.
> EVERY task MUST have: Agent Profile + Parallelization + QA Scenarios.

- [x] 1. Verify OpenCode addon contract and freeze implementation assumptions

  **What to do**: Research the exact OpenCode file formats and extension points for commands, agents, skills, tools, and plugins. Create `docs/architecture/opencode-contract.md` capturing target OpenCode version/contract, expected `.opencode` paths, plugin registration mechanics, tool invocation conventions, and unresolved external API risks. Update package architecture decisions in repo docs if needed.
  **Must NOT do**: Do not implement templates from assumptions before documenting the contract. Do not fetch or store proprietary code.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: requires external-doc validation and architecture decisions.
  - Skills: [] - No specialized bundled skill required.
  - Omitted: [`frontend-ui-ux`] - no UI work.

  **Parallelization**: Can Parallel: YES | Wave 1 | Blocks: 2,5,8 | Blocked By: none

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:438-466` - command layer inventory.
  - PRD: `opencode_hyperflow_complete_prd.md:557-683` - required installed `.opencode` file structure.
  - Oracle finding: verify OpenCode contract before implementing asset format details.

  **Acceptance Criteria**:
  - [ ] `docs/architecture/opencode-contract.md` exists and lists exact target contract or documented unknowns.
  - [ ] `npm run lint` exits 0 after docs are added once package scripts exist; before scripts exist, this task records evidence as file existence and Markdown content only.
  - [ ] Contract doc includes a decision on whether unknown plugin APIs are scaffolded, mocked, or blocked.

  **QA Scenarios**:
  ```
  Scenario: Contract document captures target assumptions
    Tool: Bash
    Steps: test -s docs/architecture/opencode-contract.md && grep -E "Target OpenCode|Commands|Agents|Skills|Tools|Plugins|Unknowns" docs/architecture/opencode-contract.md
    Expected: command exits 0 and each required heading is present.
    Evidence: .sisyphus/evidence/task-1-opencode-contract.txt

  Scenario: Missing contract doc fails clearly
    Tool: Bash
    Steps: test -s docs/architecture/opencode-contract.md
    Expected: command exits non-zero if the doc is missing or empty.
    Evidence: .sisyphus/evidence/task-1-opencode-contract-error.txt
  ```

  **Commit**: YES | Message: `docs(architecture): document opencode addon contract` | Files: `docs/architecture/opencode-contract.md`

- [x] 2. Bootstrap TypeScript package, CLI shell, configs, fixtures, and CI

  **What to do**: Create Node 20+ TypeScript package using npm scripts. Add `package.json`, lockfile, `tsconfig.json`, lint config, Vitest config, source directories, fixture directories, `.github/workflows/ci.yml`, and CLI entry `src/cli/index.ts` with commands `install`, `doctor`, `init`, `status`, `export` stubbed to structured errors until implemented. Build to `dist/cli.js` and expose `bin.opencode-hyperflow`.
  **Must NOT do**: Do not implement workflow behavior beyond CLI parsing and structured "not implemented" results. Do not install target-project dependencies.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: foundational repo bootstrap with config, package, CI, tests.
  - Skills: [] - Standard TypeScript package work.
  - Omitted: [`building-native-ui`] - no native UI.

  **Parallelization**: Can Parallel: YES | Wave 1 | Blocks: 3,5,6,7 | Blocked By: none

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:3317-3327` - package commands.
  - PRD: `opencode_hyperflow_complete_prd.md:3400-3467` - MVP inventory.
  - Metis directive: repo is greenfield; include package scaffolding and exact commands.

  **Acceptance Criteria**:
  - [ ] `npm install` exits 0.
  - [ ] `npm run typecheck` exits 0.
  - [ ] `npm run lint` exits 0.
  - [ ] `npm test` exits 0.
  - [ ] `npm run build` exits 0 and creates `dist/cli.js`.
  - [ ] `node dist/cli.js --help` exits 0 and lists package-level commands.

  **QA Scenarios**:
  ```
  Scenario: Package builds and CLI help is available
    Tool: Bash
    Steps: npm install && npm run typecheck && npm run lint && npm test && npm run build && node dist/cli.js --help
    Expected: all commands exit 0; help includes install, doctor, init, status, export.
    Evidence: .sisyphus/evidence/task-2-package-bootstrap.txt

  Scenario: Unknown CLI command fails with useful error
    Tool: Bash
    Steps: npm run build && node dist/cli.js unknown-command
    Expected: command exits non-zero and output contains "Unknown command" plus usage hint.
    Evidence: .sisyphus/evidence/task-2-package-bootstrap-error.txt
  ```

  **Commit**: YES | Message: `chore(package): bootstrap hyperflow typescript cli` | Files: package/config/source/fixture/CI bootstrap files

- [x] 3. Implement versioned schemas, migrations, and state transition model

  **What to do**: Add Zod schemas and JSON Schema generation for state, specs, questions, decisions, plans, tasks, test map, quality gates, quality report, approvals, workflow run/audit events, migration records, and diagnostics. Implement valid phases and illegal transitions from the PRD. Add migration registry and tests for v1 identity migration and invalid-state recovery.
  **Must NOT do**: Do not let workflow code write unvalidated artifacts. Do not duplicate full artifact bodies in `state.json`.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: core correctness and migration architecture.
  - Skills: [] - Schema/state work.
  - Omitted: [`frontend-ui-ux`] - no UI.

  **Parallelization**: Can Parallel: NO | Wave 1 | Blocks: 4,9,10,11,12,13,14,15 | Blocked By: 2

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:2234-2287` - state machine phases and illegal transitions.
  - PRD: `opencode_hyperflow_complete_prd.md:3025-3167` - state/artifact schemas.
  - Oracle finding: schema versions and migrations must be Foundation deliverables.

  **Acceptance Criteria**:
  - [ ] `npm test -- --run schema` exits 0.
  - [ ] Invalid phase transition `STACK_UNKNOWN -> PLAN_DRAFTED` is rejected by tests.
  - [ ] Filename-ID mismatch for `SPEC-0001.md` containing `id: SPEC-0002` is rejected.
  - [ ] Migration registry can migrate v1 fixture to current version without data loss.

  **QA Scenarios**:
  ```
  Scenario: Valid schemas and migrations pass
    Tool: Bash
    Steps: npm run build && npm test -- --run schema
    Expected: exit 0; output includes state, spec, question, decision, plan, task, test-map, quality-gates, migration tests.
    Evidence: .sisyphus/evidence/task-3-schemas.txt

  Scenario: Corrupt state is rejected
    Tool: Bash
    Steps: npm run build && node dist/cli.js doctor --target ./fixtures/corrupt-hyperflow-state --json
    Expected: non-zero or degraded status; JSON includes invalid state diagnostic and no mutation occurs.
    Evidence: .sisyphus/evidence/task-3-schemas-error.json
  ```

  **Commit**: YES | Message: `feat(core): add versioned schemas and state transitions` | Files: `src/core/**`, `tests/**`, fixtures

- [x] 4. Implement artifact repository, deterministic IDs, locks, backups, and audit events

  **What to do**: Implement `ArtifactRepository` for `.hyperflow` read/write operations. Add deterministic ID allocation (`SPEC-0001`, `Q-0001`, `DEC-0001`, `PLAN-0001`, `TASK-0001`), filename-ID validation, atomic writes, backup creation, lightweight lock file for state writes, and audit event append-only log. Include Windows-safe behavior and avoid symlink dependency.
  **Must NOT do**: Do not write `.opencode` installer files here. Do not treat `active-plan.md` as canonical.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: foundational IO safety and concurrency.
  - Skills: []
  - Omitted: [`supabase-postgres-best-practices`] - no database work.

  **Parallelization**: Can Parallel: NO | Wave 1 | Blocks: 5,9,10,11,12,13 | Blocked By: 3

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:535-553` - key `.hyperflow` artifacts.
  - PRD: `opencode_hyperflow_complete_prd.md:2600-2672` - atomic spec/question/decision schema behavior.
  - Oracle finding: active plan mirror should be regenerated from `state.activePlanId`.

  **Acceptance Criteria**:
  - [ ] Artifact writes are atomic and validated before commit.
  - [ ] Duplicate IDs are rejected.
  - [ ] Backups are written before migration or destructive overwrite.
  - [ ] Lock contention test exits with controlled diagnostic.

  **QA Scenarios**:
  ```
  Scenario: Atomic artifact write creates deterministic files
    Tool: Bash
    Steps: npm run build && npm test -- --run artifact-repository
    Expected: exit 0; test fixture contains deterministic SPEC/Q/DEC/PLAN/TASK IDs.
    Evidence: .sisyphus/evidence/task-4-artifacts.txt

  Scenario: Duplicate artifact ID is rejected
    Tool: Bash
    Steps: npm run build && npm test -- --run duplicate-id
    Expected: exit 0; test asserts repository rejects duplicate ID and leaves existing file unchanged.
    Evidence: .sisyphus/evidence/task-4-artifacts-error.txt
  ```

  **Commit**: YES | Message: `feat(core): add artifact repository and deterministic ids` | Files: `src/core/artifacts/**`, tests/fixtures

- [x] 5. Implement safe installer, template renderer, conflict policy, and recovery

  **What to do**: Implement `opencode-hyperflow install` with `--target`, `--dry-run`, `--force`, `--minimal`, `--json`. Detect repo root and OpenCode config. Render `.opencode` template assets and initialize `.hyperflow`. Enforce conflict policy: identical no-op; managed file update only by version rules; non-identical user file refused by default with conflict report; backup before overwrite; partial-install recovery records and can rollback.
  **Must NOT do**: Do not silently overwrite files. Do not require OpenCode to be installed for dry-run fixture tests unless contract requires it.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: high-risk filesystem behavior.
  - Skills: []
  - Omitted: [`playwright`] - no browser.

  **Parallelization**: Can Parallel: NO | Wave 2 | Blocks: 6,8,10 | Blocked By: 1,2,4

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:1114-1161` - `/hf-init` initialization requirements.
  - PRD: `opencode_hyperflow_complete_prd.md:3329-3351` - installer behavior and acceptance.
  - Oracle guardrail: no silent overwrite.

  **Acceptance Criteria**:
  - [ ] `node dist/cli.js install --dry-run --target ./fixtures/empty-project` exits 0 and writes no files.
  - [ ] Install creates `.opencode/` and `.hyperflow/` required structures.
  - [ ] Reinstall is idempotent with no unexpected diffs.
  - [ ] Conflict fixture refuses overwrite by default and exits non-zero with conflict paths.
  - [ ] `--force` creates backups before overwrite.

  **QA Scenarios**:
  ```
  Scenario: Fresh install and reinstall are safe
    Tool: Bash
    Steps: npm run build && node dist/cli.js install --target ./fixtures/empty-project && node dist/cli.js install --target ./fixtures/empty-project --json
    Expected: both commands exit 0; second JSON reports no-op/idempotent changes.
    Evidence: .sisyphus/evidence/task-5-installer.txt

  Scenario: Conflict install refuses overwrite
    Tool: Bash
    Steps: npm run build && node dist/cli.js install --target ./fixtures/conflicting-install-project
    Expected: command exits non-zero; output contains conflict path and backup/force guidance; conflicting file unchanged.
    Evidence: .sisyphus/evidence/task-5-installer-error.txt
  ```

  **Commit**: YES | Message: `feat(installer): add safe install and conflict handling` | Files: `src/installer/**`, templates, tests/fixtures

- [x] 6. Implement doctor diagnostics, JSON output, and partial install detection

  **What to do**: Implement `doctor` for repo/OpenCode detection, installed asset counts, `.hyperflow` structure, schema validity, stack status, git repo status, configured commands, partial installs, corrupt state, and missing dependencies. Support human and JSON output. Doctor must be read-only.
  **Must NOT do**: Do not auto-fix in doctor. Do not run target-project tests unless explicitly configured and safe.

  **Recommended Agent Profile**:
  - Category: `quick` - Reason: deterministic diagnostics once installer/schema exists.
  - Skills: []
  - Omitted: [`ai-slop-remover`] - no cleanup task.

  **Parallelization**: Can Parallel: YES | Wave 2 | Blocks: 10,15,20 | Blocked By: 2,3,5

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:3355-3396` - doctor checks and example output.
  - Metis directive: include happy/failure QA for missing OpenCode, invalid state, partial install recovery.

  **Acceptance Criteria**:
  - [ ] `node dist/cli.js doctor --target ./fixtures/empty-project --json` reports missing install clearly.
  - [ ] Doctor on installed fixture reports agent/command/skill/tool/plugin counts.
  - [ ] Doctor on corrupt state fixture reports schema error with path.
  - [ ] Doctor never mutates fixture files.

  **QA Scenarios**:
  ```
  Scenario: Doctor reports healthy installed fixture
    Tool: Bash
    Steps: npm run build && node dist/cli.js install --target ./fixtures/empty-project && node dist/cli.js doctor --target ./fixtures/empty-project --json
    Expected: exit 0; JSON includes installed counts, state valid, atomic folders found.
    Evidence: .sisyphus/evidence/task-6-doctor.json

  Scenario: Doctor reports corrupt state without mutation
    Tool: Bash
    Steps: npm run build && node dist/cli.js doctor --target ./fixtures/corrupt-hyperflow-state --json
    Expected: non-zero or warning status; JSON includes schema diagnostic; fixture file checksum unchanged.
    Evidence: .sisyphus/evidence/task-6-doctor-error.json
  ```

  **Commit**: YES | Message: `feat(doctor): add read-only hyperflow diagnostics` | Files: `src/installer/doctor*`, tests/fixtures

- [x] 7. Implement stack and project convention adapters plus dynamic test selection baseline

  **What to do**: Implement `hf_detect_stack`, `hf_prompt_for_stack` question artifact generation, `hf_detect_project_conventions`, and baseline `hf_select_tests`. Support empty repo, TypeScript/Vite/Vitest, Next.js, Node API, Python/pytest, FastAPI, Go, Rust. Generate test commands and missing dependency lists but never install dependencies.
  **Must NOT do**: Do not hardcode one global test framework. Do not install missing BDD/property/fuzz dependencies.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: adapter matrix and cross-ecosystem fixtures.
  - Skills: []
  - Omitted: [`supabase-postgres-best-practices`] - not a DB query task.

  **Parallelization**: Can Parallel: YES | Wave 2 | Blocks: 13,14,15 | Blocked By: 2,3

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:2465-2543` - detection tools.
  - PRD: `opencode_hyperflow_complete_prd.md:2910-2944` - dynamic testing library selection matrix.

  **Acceptance Criteria**:
  - [ ] Empty fixture returns `status: unknown` and creates stack question candidates.
  - [ ] TypeScript Vite fixture selects Vitest over Jest.
  - [ ] Python fixture selects pytest and Hypothesis as property candidate.
  - [ ] Go fixture prefers native `go test` and native fuzz when available.
  - [ ] Missing dependencies are listed, not installed.

  **QA Scenarios**:
  ```
  Scenario: Detects TypeScript Vite/Vitest correctly
    Tool: Bash
    Steps: npm run build && node dist/cli.js detect-stack --target ./fixtures/typescript-vite-vitest --json
    Expected: exit 0; JSON includes typescript, vite, package manager, vitest.
    Evidence: .sisyphus/evidence/task-7-stack-detect.json

  Scenario: Empty repo produces stack questions not guesses
    Tool: Bash
    Steps: npm run build && node dist/cli.js init --target ./fixtures/empty-project --json
    Expected: exit 0; JSON or generated artifacts indicate STACK_UNKNOWN and stack questions; no fake framework selected.
    Evidence: .sisyphus/evidence/task-7-stack-detect-error.json
  ```

  **Commit**: YES | Message: `feat(adapters): add stack detection and test selection baseline` | Files: `src/adapters/**`, fixtures, tests

- [x] 8. Generate complete `.opencode` asset inventory with status metadata

  **What to do**: Add templates for all 21 commands, 16 agents, 34 skills, 36 explicit PRD-listed tool files, 6 plugins. Each template must include purpose, inputs, preconditions, outputs, safety boundaries, status (`scaffolded` or `functional`), version marker, and references to canonical tool/workflow implementation. Foundation templates may be scaffolded, but MVP-required templates must be upgradeable to functional later. Add an inventory note documenting that the PRD prose/doctor example mentions 34 tools while the installed file list explicitly enumerates 36, and use 36 as canonical.
  **Must NOT do**: Do not mark an asset functional until tests exercise its workflow. Do not duplicate durable state truth inside template prose.

  **Recommended Agent Profile**:
  - Category: `writing` - Reason: large structured template authoring.
  - Skills: []
  - Omitted: [`frontend-ui-ux`] - no UI.

  **Parallelization**: Can Parallel: YES | Wave 2 | Blocks: 9,10,11,12 | Blocked By: 1,5

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:557-683` - required file structure.
  - PRD: `opencode_hyperflow_complete_prd.md:733-1109` - agent detailed requirements.
  - PRD: `opencode_hyperflow_complete_prd.md:1112-1711` - command detailed requirements.

  **Acceptance Criteria**:
  - [ ] Installed fixture contains exactly 16 agent files, 21 command files, 34 skill directories with `SKILL.md`, 36 tool files, and 6 plugin files.
  - [ ] Doctor reports matching counts.
  - [ ] Every template has a version marker and status metadata.

  **QA Scenarios**:
  ```
  Scenario: Installed asset inventory matches PRD counts
    Tool: Bash
    Steps: npm run build && node dist/cli.js install --target ./fixtures/empty-project --force && node dist/cli.js doctor --target ./fixtures/empty-project --json
    Expected: exit 0; JSON reports agents=16, commands=21, skills=34, tools=36, plugins=6, plus a documented PRD count discrepancy note.
    Evidence: .sisyphus/evidence/task-8-assets.json

  Scenario: Missing asset is detected by doctor
    Tool: Bash
    Steps: npm run build && rm -f ./fixtures/partial-install-project/.opencode/commands/hf-init.md; node dist/cli.js doctor --target ./fixtures/partial-install-project --json
    Expected: non-zero or warning status; JSON names missing hf-init.md.
    Evidence: .sisyphus/evidence/task-8-assets-error.json
  ```

  **Commit**: YES | Message: `feat(templates): add complete opencode asset inventory` | Files: `src/templates/**`, tests

- [x] 9. Implement workflow kernel, router, permissions, checkpoints, and audit trail

  **What to do**: Implement a central kernel used by every command: read state, validate schema, validate phase transition, resolve blockers, enforce permission/checkpoint policy, execute deterministic workflow/tool, write state/artifacts, append audit event, recommend next command. Implement plugin stubs and internal equivalents for `hyperflow-core`, `router`, `context`, `permissions`, `checkpoints`, `telemetry`.
  **Must NOT do**: Do not let individual commands bypass kernel checks. Do not permit telemetry beyond local audit events.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: central orchestration and safety design.
  - Skills: []
  - Omitted: [`playwright`] - no browser work.

  **Parallelization**: Can Parallel: NO | Wave 3 | Blocks: 10-18 | Blocked By: 3,4,8

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:2234-2461` - plugin requirements, permissions, checkpoints, telemetry.
  - PRD: `opencode_hyperflow_complete_prd.md:3171-3254` - permissions and safety requirements.
  - Oracle guardrail: all commands must enforce phase, blockers, approvals.

  **Acceptance Criteria**:
  - [ ] Illegal transitions are rejected through CLI and unit tests.
  - [ ] Approval-required operations return structured blocked result, not mutation.
  - [ ] Audit log records command, phase before/after, artifacts changed, and next action.
  - [ ] Telemetry defaults to local/no-op only.

  **QA Scenarios**:
  ```
  Scenario: Kernel allows legal init flow
    Tool: Bash
    Steps: npm run build && node dist/cli.js init --target ./fixtures/empty-project --json
    Expected: exit 0; JSON includes phase INITIALIZED or STACK_UNKNOWN, next recommended action, audit event path.
    Evidence: .sisyphus/evidence/task-9-kernel.json

  Scenario: Kernel blocks illegal implementation before specs
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-implement --target ./fixtures/empty-project TASK-0001 --json
    Expected: non-zero; JSON says phase/precondition blocked and no app code changed.
    Evidence: .sisyphus/evidence/task-9-kernel-error.json
  ```

  **Commit**: YES | Message: `feat(core): add workflow kernel and safety gates` | Files: `src/core/workflow/**`, plugins/templates/tests

- [x] 10. Implement `/hf-init`, `/hf-status`, `/hf-reset`, and `.hyperflow` initialization

  **What to do**: Wire command templates and CLI aliases for init/status/reset. `/hf-init` creates `.hyperflow` structure, default state, quality gates, handoff seed, stack detection, and stack question artifacts when unknown. `/hf-status` derives current phase, active plan, current task, blockers, recent decisions, gates, next action. `/hf-reset` supports soft and task reset; full reset requires explicit approval flag and backup.
  **Must NOT do**: Do not overwrite existing `.hyperflow` without backup/approval. Do not delete user decisions on reset.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: first real workflow using state/kernel/installer.
  - Skills: []
  - Omitted: [`frontend-ui-ux`] - no UI.

  **Parallelization**: Can Parallel: NO | Wave 3 | Blocks: 11-15 | Blocked By: 5,6,9

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:1114-1161` - `/hf-init`.
  - PRD: `opencode_hyperflow_complete_prd.md:1652-1711` - `/hf-status` and `/hf-reset`.

  **Acceptance Criteria**:
  - [ ] Fresh init creates required `.hyperflow` folders and valid `state.json`.
  - [ ] Init twice is idempotent.
  - [ ] Status works at any phase and is derived from artifacts.
  - [ ] Full reset without explicit approval is blocked.

  **QA Scenarios**:
  ```
  Scenario: Init and status succeed in empty fixture
    Tool: Bash
    Steps: npm run build && node dist/cli.js init --target ./fixtures/empty-project --json && node dist/cli.js status --target ./fixtures/empty-project --json
    Expected: both exit 0; status JSON includes phase, stack status, unresolved questions, next action.
    Evidence: .sisyphus/evidence/task-10-init-status.json

  Scenario: Full reset without approval is blocked
    Tool: Bash
    Steps: npm run build && node dist/cli.js reset full --target ./fixtures/empty-project --json
    Expected: non-zero; JSON says approval required; `.hyperflow/decisions` remains unchanged.
    Evidence: .sisyphus/evidence/task-10-reset-error.json
  ```

  **Commit**: YES | Message: `feat(workflows): implement init status and reset basics` | Files: workflows/commands/tests

- [x] 11. Implement PRD ingestion, freeform spec, atomic artifact writing, and spec validation

  **What to do**: Implement `/hf-load-prd <path>` and `/hf-spec <text>`. Save raw PRD/snippet, create PRD index and summary, atomize into specs/questions/decisions, validate specs, preserve source section mappings, and detect stack if needed. Implement tools `hf_ingest_prd`, `hf_atomize_prd`, `hf_write_atomic_spec`, `hf_write_atomic_question`, `hf_write_atomic_decision`, `hf_validate_specs`.
  **Must NOT do**: Do not hide ambiguity in spec prose. Do not read PRD paths outside target repo unless explicit `--allow-external-prd` is added and approved.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: structured extraction and traceability.
  - Skills: []
  - Omitted: [`supabase-postgres-best-practices`] - no DB work.

  **Parallelization**: Can Parallel: NO | Wave 3 | Blocks: 12,13,14 | Blocked By: 3,4,8,9,10

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:242-299` - complete PRD ingestion journey.
  - PRD: `opencode_hyperflow_complete_prd.md:1164-1249` - `/hf-load-prd` and `/hf-spec`.
  - PRD: `opencode_hyperflow_complete_prd.md:2574-2672` - PRD/spec tools.

  **Acceptance Criteria**:
  - [ ] Valid markdown PRD generates `.hyperflow/prd/source.md`, `index.json`, `extracted-summary.md`, specs, questions, decisions.
  - [ ] Ambiguous PRD sections create separate `Q-*` files.
  - [ ] Explicit decisions create separate `DEC-*` files.
  - [ ] Path traversal PRD input is rejected by default.

  **QA Scenarios**:
  ```
  Scenario: Load PRD creates atomic artifacts
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-load-prd ./fixtures/mvp-workflow-project/docs/product-prd.md --target ./fixtures/mvp-workflow-project --json
    Expected: exit 0; JSON lists generated SPEC/Q/DEC IDs and PRD index path.
    Evidence: .sisyphus/evidence/task-11-prd-ingestion.json

  Scenario: PRD path traversal is blocked
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-load-prd ../outside.md --target ./fixtures/mvp-workflow-project --json
    Expected: non-zero; JSON includes path policy violation; no `.hyperflow/prd/source.md` created from outside file.
    Evidence: .sisyphus/evidence/task-11-prd-ingestion-error.json
  ```

  **Commit**: YES | Message: `feat(workflows): add prd ingestion and atomic specs` | Files: workflows/tools/templates/tests

- [x] 12. Implement clarification, decisions, planning, replanning, activation, and plan validation

  **What to do**: Implement `/hf-clarify`, `/hf-plan`, `/hf-replan`. Resolve questions into decisions, mark questions resolved, update affected specs. Generate plan versions mapped to specs/decisions/risks/architecture/contracts/test implications. Validate plans, preserve prior versions, activate selected plan by `state.activePlanId`, and regenerate `active-plan.md` mirror.
  **Must NOT do**: Do not plan while `STACK_UNKNOWN` has blocking questions. Do not overwrite existing plan versions.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: central planning workflow and traceability.
  - Skills: []
  - Omitted: [`playwright`] - no browser.

  **Parallelization**: Can Parallel: NO | Wave 3 | Blocks: 13,14 | Blocked By: 3,4,8,9,11

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:379-414` - re-planning journey.
  - PRD: `opencode_hyperflow_complete_prd.md:1323-1410` - clarify/plan/replan commands.
  - PRD: `opencode_hyperflow_complete_prd.md:2676-2708` - planning tools.

  **Acceptance Criteria**:
  - [ ] `/hf-clarify` resolves question files into decision files with links.
  - [ ] `/hf-plan` creates `PLAN-*.md` mapped to every confirmed spec.
  - [ ] `/hf-replan` creates a new plan version and records feedback decision.
  - [ ] Active plan mirror is regenerated from `state.activePlanId` and not symlink-dependent.

  **QA Scenarios**:
  ```
  Scenario: Plan generation and activation succeeds after clarification
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-clarify --target ./fixtures/mvp-workflow-project --answer-file ./fixtures/mvp-workflow-project/answers/stack.json --json && node dist/cli.js hf-plan --target ./fixtures/mvp-workflow-project --approve --json
    Expected: exit 0; JSON includes PLAN ID, activePlanId, active-plan.md path, zero blocking questions.
    Evidence: .sisyphus/evidence/task-12-planning.json

  Scenario: Planning is blocked with unresolved stack question
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-plan --target ./fixtures/empty-project --json
    Expected: non-zero; JSON names unresolved Q IDs and does not create PLAN file.
    Evidence: .sisyphus/evidence/task-12-planning-error.json
  ```

  **Commit**: YES | Message: `feat(workflows): add clarification and planning` | Files: workflows/tools/templates/tests

- [x] 13. Implement task graph, next-task selection, test-map generation, and context packs

  **What to do**: Implement `/hf-tasks`, `/hf-testmap`, `/hf-next` selection, `hf_write_tasks`, `hf_next_task`, `hf_select_tests`, `hf_generate_test_command`, and `hf_compact_context`. Tasks must map to specs/decisions/acceptance criteria, include dependencies, expected tests, risk, status, and parallelizable flag. Context packs must select minimal relevant artifacts per phase.
  **Must NOT do**: Do not create implementation tasks with no spec/decision links unless explicitly marked non-implementation/scaffolding. Do not install missing test dependencies.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: task DAG and test strategy are core dependencies for implementation.
  - Skills: []
  - Omitted: [`frontend-ui-ux`] - no UI.

  **Parallelization**: Can Parallel: NO | Wave 3 | Blocks: 14,15 | Blocked By: 7,9,11,12

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:874-919` - task-slicer and test-strategist.
  - PRD: `opencode_hyperflow_complete_prd.md:1413-1471` - `/hf-tasks` and `/hf-testmap`.
  - PRD: `opencode_hyperflow_complete_prd.md:2712-2793` - task/testing tools.

  **Acceptance Criteria**:
  - [ ] Every confirmed spec maps to at least one task or explicit non-implementation note.
  - [ ] Dependency graph has no impossible first tasks.
  - [ ] Test map selects existing framework from fixture.
  - [ ] Context pack excludes raw long logs and unrelated specs.

  **QA Scenarios**:
  ```
  Scenario: Task graph and test map generated for MVP fixture
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-tasks --target ./fixtures/mvp-workflow-project --json && node dist/cli.js hf-testmap --target ./fixtures/mvp-workflow-project --json
    Expected: exit 0; tasks.json and test-map.json exist; test map commands populated or setup-required.
    Evidence: .sisyphus/evidence/task-13-tasks-testmap.json

  Scenario: Task graph validation rejects orphan implementation task
    Tool: Bash
    Steps: npm run build && npm test -- --run orphan-task
    Expected: exit 0; test asserts orphan implementation task is rejected with relatedSpecs diagnostic.
    Evidence: .sisyphus/evidence/task-13-tasks-testmap-error.txt
  ```

  **Commit**: YES | Message: `feat(workflows): add task graph and test map` | Files: workflows/tools/adapters/tests

- [x] 14. Implement one-task TDD implementation loop, repair cap, failure compression, and handoff updates

  **What to do**: Implement `/hf-implement [task-id]`, `/hf-next`, core `/hf-loop` for MVP. Load task context pack, write failing test first unless task is scaffolding-only, run targeted test and confirm failure, apply minimal implementation patch, rerun targeted/related tests, cap repair loops at three, compress failures, update task status, audit, and handoff.
  **Must NOT do**: Do not mutate app code without valid task/spec/test expectations and phase permission. Do not continue after repair cap.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: controlled code mutation workflow and TDD enforcement.
  - Skills: []
  - Omitted: [`playwright`] - no browser for MVP CLI fixture.

  **Parallelization**: Can Parallel: NO | Wave 3 | Blocks: 15,16 | Blocked By: 9,13

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:981-1004` - build-engineer.
  - PRD: `opencode_hyperflow_complete_prd.md:1474-1531` - implement/next/loop commands.
  - PRD: `opencode_hyperflow_complete_prd.md:2087-2113` - TDD and minimal-diff skills.

  **Acceptance Criteria**:
  - [ ] Implementation writes or verifies a failing test before code patch for non-scaffolding task.
  - [ ] Test failure and pass evidence are recorded.
  - [ ] Three failed repairs mark task blocked with compressed failure summary.
  - [ ] Handoff updates after task completion or blocker.

  **QA Scenarios**:
  ```
  Scenario: One-task TDD flow completes in fixture
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-implement TASK-0001 --target ./fixtures/mvp-workflow-project --json
    Expected: exit 0; JSON includes red test evidence, green test evidence, changed files, task status passed, handoff path.
    Evidence: .sisyphus/evidence/task-14-implement.json

  Scenario: Repair cap blocks repeated failure
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-implement TASK-FAILS --target ./fixtures/mvp-workflow-project --json
    Expected: non-zero or blocked status; JSON includes repairLoops=3 and compressed failure summary.
    Evidence: .sisyphus/evidence/task-14-implement-error.json
  ```

  **Commit**: YES | Message: `feat(workflows): add tdd implementation loop` | Files: workflows/tools/tests/fixtures

- [x] 15. Implement MVP verification, review, quality report, and handoff

  **What to do**: Implement `/hf-verify`, `/hf-review` MVP behavior, `hf_run_tests`, `hf_parse_failures`, `hf_handoff`, and quality report writing. Run available lint/typecheck/tests, validate specs/tasks/plans/test map, summarize failures, run basic spec/test/diff review, and write `.hyperflow/quality-report.json`, `.hyperflow/verification/review.md`, `.hyperflow/handoff.md`.
  **Must NOT do**: Do not mark unavailable gates as passed; mark setup-required or skipped with rationale. Do not include raw huge logs in user-facing output.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: verification and evidence contracts.
  - Skills: []
  - Omitted: [`frontend-ui-ux`] - no UI.

  **Parallelization**: Can Parallel: NO | Wave 4 | Blocks: 16-18,20 | Blocked By: 6,9,13,14

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:1007-1028` - review-sentinel.
  - PRD: `opencode_hyperflow_complete_prd.md:1534-1565` - `/hf-verify`.
  - PRD: `opencode_hyperflow_complete_prd.md:3152-3167` - quality report schema.

  **Acceptance Criteria**:
  - [ ] Quality report includes pass/fail/setup-required gates with evidence pointers.
  - [ ] Review report covers spec compliance, test quality, maintainability, security-sensitive paths at basic level.
  - [ ] Handoff includes phase, active plan, decisions, tasks, changed files, tests, known failures, next action.
  - [ ] Raw logs are saved under verification and summarized in report.

  **QA Scenarios**:
  ```
  Scenario: Verify writes quality report and handoff
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-verify --target ./fixtures/mvp-workflow-project --json && node dist/cli.js hf-handoff --target ./fixtures/mvp-workflow-project --json
    Expected: exit 0; quality-report.json and handoff.md exist with evidence pointers and next action.
    Evidence: .sisyphus/evidence/task-15-verify.json

  Scenario: Failing tests are compressed
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-verify --target ./fixtures/mvp-workflow-project-failing-tests --json
    Expected: non-zero or failed gate; JSON includes compressed failure command, files, assertions, likely root cause, suggested next action.
    Evidence: .sisyphus/evidence/task-15-verify-error.json
  ```

  **Commit**: YES | Message: `feat(workflows): add verification reports and handoff` | Files: workflows/tools/tests

- [x] 16. Implement v0.2 bugfix and refactor workflows with regression and characterization gates

  **What to do**: Implement `/hf-bugfix` and `/hf-refactor`. Bugfix converts report to expected behavior, writes `SPEC-BUG-*`, reproduction questions, regression test expectations, likely affected files, and requires failing regression test before patch. Refactor marks behavior-preserving, checks coverage, creates characterization tasks/tests when insufficient, and forbids behavior change unless approved.
  **Must NOT do**: Do not patch bug before regression test artifact exists. Do not refactor without characterization coverage or explicit waiver artifact.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: specialized workflows and safety gates.
  - Skills: []
  - Omitted: [`frontend-ui-ux`] - no UI.

  **Parallelization**: Can Parallel: YES | Wave 4 | Blocks: 18 | Blocked By: 11,13,14,15

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:314-377` - bugfix/refactor journeys.
  - PRD: `opencode_hyperflow_complete_prd.md:1252-1320` - bugfix/refactor commands.
  - PRD: `opencode_hyperflow_complete_prd.md:1994-2017` - regression and characterization skills.

  **Acceptance Criteria**:
  - [ ] `/hf-bugfix` creates bug spec, reproduction questions if needed, regression task with test expectation.
  - [ ] `/hf-refactor` creates behavior-preserving spec/task and characterization requirement.
  - [ ] Implementation is blocked until regression/characterization gate is satisfied.
  - [ ] Behavior changes require accepted decision.

  **QA Scenarios**:
  ```
  Scenario: Bugfix workflow requires regression-first
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-bugfix "Invalid tenant users can see projects" --target ./fixtures/mvp-workflow-project --json
    Expected: exit 0; creates SPEC-BUG ID and task requiring failing regression test before implementation.
    Evidence: .sisyphus/evidence/task-16-bugfix.json

  Scenario: Refactor without characterization is blocked
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-refactor "Refactor auth module without changing behavior" --target ./fixtures/refactor-no-coverage --json
    Expected: blocked status; JSON names characterization test requirement and no app code changes.
    Evidence: .sisyphus/evidence/task-16-refactor-error.json
  ```

  **Commit**: YES | Message: `feat(workflows): add bugfix and refactor flows` | Files: workflows/tools/templates/tests

- [x] 17. Implement v0.2 BDD, coverage, security review, CI generation, and release artifacts

  **What to do**: Implement `bdd-writer`, BDD selection/execution, coverage execution, `security-auditor`, `hf_run_lint`, `hf_run_typecheck`, `hf_run_coverage`, `hf_run_bdd`, `hf_generate_ci`, `hf_generate_release_notes`, and partial `/hf-ship`. Generate GitHub Actions first, release notes, rollback, observability checklist. Ship readiness blocks on failed required gates and never deploys.
  **Must NOT do**: Do not run production deployment. Do not require BDD for internal-only logic.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: multiple quality gates and release artifacts.
  - Skills: []
  - Omitted: [`playwright`] - browser e2e deferred to v1.0.

  **Parallelization**: Can Parallel: YES | Wave 4 | Blocks: 20 | Blocked By: 13,15

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:416-423` - release preparation.
  - PRD: `opencode_hyperflow_complete_prd.md:922-1071` - BDD/security/release agents.
  - PRD: `opencode_hyperflow_complete_prd.md:1609-1649` - review/ship commands.

  **Acceptance Criteria**:
  - [ ] BDD scenarios are generated only for user-observable behavior and linked to spec IDs.
  - [ ] Coverage gate records coverage output or setup-required status.
  - [ ] Security review is mandatory for auth/payment/tenant/file/secret/network paths.
  - [ ] `/hf-ship` generates CI/release/rollback artifacts and blocks when gates fail.

  **QA Scenarios**:
  ```
  Scenario: Ship generates artifacts after passing gates
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-ship --target ./fixtures/mvp-workflow-project --json
    Expected: exit 0; `.hyperflow/ci/github-actions.yml`, release.md, rollback.md created; no deploy command executed.
    Evidence: .sisyphus/evidence/task-17-ship.json

  Scenario: Ship blocks on failed required gate
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-ship --target ./fixtures/mvp-workflow-project-failing-tests --json
    Expected: non-zero; JSON names failed gates and no release-ready status.
    Evidence: .sisyphus/evidence/task-17-ship-error.json
  ```

  **Commit**: YES | Message: `feat(quality): add bdd coverage security and ship artifacts` | Files: workflows/tools/templates/tests

- [x] 18. Implement v0.3 fuzz/property, ablation, drift detection, and quality scoring

  **What to do**: Implement `/hf-fuzz`, `/hf-ablate`, `hf_run_fuzz`, `hf_run_ablation`, `hf_detect_spec_drift`, `hf_detect_behavior_drift`, `hf_score_quality`. Start with bounded smoke fuzz and patch-based ablation with pre/post diff guards and guaranteed restore. Add quality score with evidence links and no black-box scores.
  **Must NOT do**: Do not run deep fuzz without approval. Do not run ablation unless restore guard is active. Do not mark weak tests as meaningful when ablation passes.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: advanced quality and source mutation safety.
  - Skills: []
  - Omitted: [`frontend-ui-ux`] - no UI.

  **Parallelization**: Can Parallel: YES | Wave 4 | Blocks: 20 | Blocked By: 15,16,17

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:940-978` - fuzz-smith and ablation-analyst.
  - PRD: `opencode_hyperflow_complete_prd.md:1568-1606` - fuzz/ablate commands.
  - PRD: `opencode_hyperflow_complete_prd.md:2796-2890` - fuzz/ablation/quality tools.

  **Acceptance Criteria**:
  - [ ] `/hf-fuzz smoke` runs bounded and stores reproducibility info where available.
  - [ ] `/hf-ablate` restores source after success, test failure, or command crash path.
  - [ ] Spec drift reports implementation/tests/contracts not mapped to specs.
  - [ ] Behavior drift for refactors requires zero unapproved changes.
  - [ ] Quality score includes category evidence.

  **QA Scenarios**:
  ```
  Scenario: Fuzz smoke and quality scoring complete
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-fuzz smoke --target ./fixtures/mvp-workflow-project --json && node dist/cli.js hf-verify --target ./fixtures/mvp-workflow-project --json
    Expected: exit 0; fuzz log exists; quality-report includes fuzzResilience and evidence pointer.
    Evidence: .sisyphus/evidence/task-18-fuzz-quality.json

  Scenario: Ablation restores source after test failure
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-ablate auth.validatePassword --target ./fixtures/ablation-auth-project --json
    Expected: command completes with testsFailedAsExpected=true; git diff or checksum confirms original source restored.
    Evidence: .sisyphus/evidence/task-18-ablation-error.json
  ```

  **Commit**: YES | Message: `feat(quality): add fuzz ablation drift and scoring` | Files: workflows/tools/tests/fixtures

- [x] 19. Implement v1.0 parallel execution, browser automation, multi-repo state, release automation, telemetry dashboard, advanced replanning, and AST-aware ablation

  **What to do**: Add v1.0 capabilities only after single-repo contracts are stable. Extend task graph with resource locks/file overlap, implement safe parallel scheduling, optional browser automation adapter, monorepo/multi-repo state, approval-gated release drafts/dry-runs, local telemetry dashboard, plan diff/rollback, and AST-aware ablation for TypeScript/Python first.
  **Must NOT do**: Do not enable parallel writes to overlapping files. Do not transfer telemetry externally. Do not perform publish/deploy without explicit approval.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: complex multi-system v1.0 architecture.
  - Skills: [`playwright`] - only for browser automation verification tasks.
  - Omitted: [`building-native-ui`] - no native UI.

  **Parallelization**: Can Parallel: YES | Wave 5 | Blocks: 20 | Blocked By: 13,15,18

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:3496-3508` - v1.0 additions.
  - PRD: `opencode_hyperflow_complete_prd.md:3512-3553` - success metrics.
  - Oracle guardrail: do not begin v1.0 features until core contracts are stable.

  **Acceptance Criteria**:
  - [ ] Scheduler runs independent tasks without overlapping unsafe file writes.
  - [ ] Browser fixture executes at least one generated user journey check with artifacts.
  - [ ] Multi-repo fixture reports per-repo stack/tasks/gates.
  - [ ] Telemetry dashboard is local static output with no external transfer.
  - [ ] AST-aware ablation mutates/restores TypeScript and Python fixtures safely.

  **QA Scenarios**:
  ```
  Scenario: Parallel scheduler respects file locks
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-loop --parallel --target ./fixtures/parallel-task-project --json
    Expected: exit 0; independent tasks run; overlapping file tasks are serialized or blocked with lock evidence.
    Evidence: .sisyphus/evidence/task-19-parallel.json

  Scenario: Release automation refuses deploy without approval
    Tool: Bash
    Steps: npm run build && node dist/cli.js hf-ship --deploy --target ./fixtures/mvp-workflow-project --json
    Expected: non-zero; JSON says explicit deploy approval required; no deploy/publish command executed.
    Evidence: .sisyphus/evidence/task-19-release-error.json
  ```

  **Commit**: YES | Message: `feat(v1): add advanced orchestration capabilities` | Files: workflows/tools/adapters/dashboard/tests

- [x] 20. Create documentation, examples, release packaging, migrations, and user-facing guides

  **What to do**: Create README, installation guide, command reference, agent/skill/tool/plugin inventory, architecture guide, safety/permission model, artifact schema reference, troubleshooting/doctor guide, migration/rollback guide, and workflow examples for greenfield, PRD ingestion, bugfix, refactor, verify/ship. Implement package dry-run/release checks and changelog process.
  **Must NOT do**: Do not document unsupported features as functional. Do not include secrets or fixture-only paths as user defaults.

  **Recommended Agent Profile**:
  - Category: `writing` - Reason: extensive documentation and release notes.
  - Skills: []
  - Omitted: [`playwright`] - no browser unless docs site is added, which is out of scope.

  **Parallelization**: Can Parallel: YES | Wave 5 | Blocks: 21, F1-F4 | Blocked By: all implementation tasks as content sources

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:3317-3396` - packaging/doctor.
  - PRD: `opencode_hyperflow_complete_prd.md:3685-3708` - final v1.0 acceptance criteria.
  - Metis directive: include docs, release metadata, migration policy.

  **Acceptance Criteria**:
  - [ ] README quickstart covers install, init, load PRD, spec, plan, tasks, testmap, implement, verify, handoff.
  - [ ] Command reference lists all 21 commands and stage status.
  - [ ] Schema reference lists durable artifact ownership and versioning.
  - [ ] `npm pack --dry-run` exits 0 and package contains intended files only.

  **QA Scenarios**:
  ```
  Scenario: Documentation inventory is complete
    Tool: Bash
    Steps: test -s README.md && grep -E "/hf-init|/hf-load-prd|/hf-verify|Safety|Doctor" README.md && test -s docs/commands.md && test -s docs/schemas.md
    Expected: exit 0; required documentation files and headings exist.
    Evidence: .sisyphus/evidence/task-20-docs.txt

  Scenario: Package dry-run excludes unintended files
    Tool: Bash
    Steps: npm run build && npm pack --dry-run
    Expected: exit 0; output includes dist, templates, README, package metadata; excludes fixtures/evidence unless intentionally packaged.
    Evidence: .sisyphus/evidence/task-20-package-error.txt
  ```

  **Commit**: YES | Message: `docs: add hyperflow guides and release packaging` | Files: docs/README/package metadata

- [x] 21. End-to-end release qualification across staged fixtures

  **What to do**: Create release qualification script that runs full suite: package checks, schema tests, installer dry-run/install/reinstall/conflict, doctor healthy/corrupt/partial, stack detection matrix, MVP workflow smoke, bugfix/refactor fixture, BDD/coverage/security/CI fixture, fuzz/ablation/drift/quality fixture, v1.0 optional fixture set, package dry-run. Store summarized evidence.
  **Must NOT do**: Do not skip slow-but-required release checks silently; mark optional v1.0 checks explicitly when feature flag disabled.

  **Recommended Agent Profile**:
  - Category: `deep` - Reason: broad release qualification and integration hardening.
  - Skills: []
  - Omitted: [`frontend-ui-ux`] - no UI.

  **Parallelization**: Can Parallel: NO | Wave 5 | Blocks: F1-F4 | Blocked By: 20

  **References**:
  - PRD: `opencode_hyperflow_complete_prd.md:2947-3021` - quality gates.
  - PRD: `opencode_hyperflow_complete_prd.md:3685-3708` - final v1.0 acceptance.

  **Acceptance Criteria**:
  - [ ] `npm run release:check` exits 0.
  - [ ] Release qualification evidence covers Foundation, MVP, v0.2, v0.3, and enabled v1.0 features.
  - [ ] Any skipped optional gate is represented in quality output as skipped/setup-required, not passed.

  **QA Scenarios**:
  ```
  Scenario: Full release qualification passes
    Tool: Bash
    Steps: npm run release:check
    Expected: exit 0; summary names all fixture groups and writes release qualification evidence.
    Evidence: .sisyphus/evidence/task-21-release-check.txt

  Scenario: Release check fails on conflict regression
    Tool: Bash
    Steps: HYPERFLOW_INJECT_CONFLICT_REGRESSION=1 npm run release:check
    Expected: non-zero; summary identifies conflict handling regression and failed fixture.
    Evidence: .sisyphus/evidence/task-21-release-check-error.txt
  ```

  **Commit**: YES | Message: `test(release): add end-to-end release qualification` | Files: scripts/tests/fixtures/docs

## Final Verification Wave (MANDATORY — after ALL implementation tasks)
> 4 review agents run in PARALLEL. ALL must APPROVE. Present consolidated results to user and get explicit "okay" before completing.
> **Do NOT auto-proceed after verification. Wait for user's explicit approval before marking work complete.**
> **Never mark F1-F4 as checked before getting user's okay.** Rejection or user feedback -> fix -> re-run -> present again -> wait for okay.
- [x] F1. Plan Compliance Audit — oracle
  - Verify every PRD final acceptance criterion has implementation evidence or explicit staged status.
  - Command: `npm run release:check && node dist/cli.js doctor --target ./fixtures/mvp-workflow-project --json`.
- [x] F2. Code Quality Review — unspecified-high
  - Review architecture boundaries, schema rigor, error handling, filesystem safety, tests, and anti-slop patterns.
  - Command: `npm run typecheck && npm run lint && npm test`.
- [x] F3. Real Manual QA — unspecified-high (+ playwright if UI)
  - Run CLI workflows hands-on in fixtures: fresh install, reinstall, conflict, corrupt state, MVP workflow, failed gates.
  - Commands: `node dist/cli.js install --dry-run --target ./fixtures/empty-project`, `node dist/cli.js install --target ./fixtures/conflicting-install-project`, `node dist/cli.js hf-verify --target ./fixtures/mvp-workflow-project`.
- [x] F4. Scope Fidelity Check — deep
  - Confirm implementation matches PRD scope without unauthorized dependency install, deploy automation, external telemetry, or fake functional statuses.
  - Command: inspect release evidence and run `npm run release:check`.

## Commit Strategy
- Use coherent vertical-slice commits, not one mega-commit.
- Recommended grouping follows task commits above.
- Never mix installer conflict policy, state schema migration, and workflow behavior in one commit unless a narrow vertical slice requires it and tests cover all touched layers.
- Tag release readiness after `release:check` passes:
  - `v0.0.x-alpha`: Foundation installer/schema/doctor.
  - `v0.1.x`: MVP workflow.
  - `v0.2.x`: bugfix/refactor/BDD/coverage/security/CI.
  - `v0.3.x`: fuzz/ablation/drift/quality scoring.
  - `v1.0.0-rc.x`: enterprise features before final.

## Success Criteria
- One-command install works and is idempotent.
- Complete PRD and freeform spec inputs produce atomic specs/questions/decisions.
- Blocking questions are explicit and resolvable into decisions.
- Planning/replanning preserves versions and active plan identity.
- Task graph is dependency-aware, testable, and spec-linked.
- Test selection is dynamic and never installs missing dependencies without approval.
- Implementation loop enforces TDD for non-scaffolding tasks.
- Verification reports quality gates with evidence and no fake passes.
- Bugfix/refactor flows enforce regression/characterization-first behavior.
- Fuzz/ablation/drift/security/release capabilities are staged, tested, and safe.
- No destructive, dependency, git, publish, deploy, migration, or external telemetry action occurs without explicit approval.
