> **Historical record — superseded.** This plan describes work as it was planned and recorded in May 2026.
> It is superseded by the v1.0 change plan in [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md),
> which reflects the project's real state. The checkboxes below record what was claimed at the time, not what shipped.
# Fix HyperFlow Tool and `/hf-load-prd` Failures

## TL;DR
> **Summary**: Repair the observed HyperFlow failures by adding regression tests, preserving strict canonical state with legacy-key migration, normalizing PRD paths including Windows separators, aligning `/hf-load-prd` with command instructions, and fixing the `hf_validate_specs` wrapper contract.
> **Deliverables**:
> - Legacy `.hyperflow/state.json` compatibility for stale `project.testRunners`, `project.linters`, and `project.typecheck` keys.
> - Robust PRD path normalization for `docs\...`, `docs/...`, `./docs/...`, absolute in-repo, and external path cases.
> - `/hf-load-prd` missing-state stop behavior matching the command template.
> - Correct `hf_validate_specs` installed/source wrapper output mapping.
> - Targeted and full test verification.
> **Effort**: Short
> **Parallel**: YES - 3 waves
> **Critical Path**: Task 1 → Task 3 → Task 5 → Final Verification

## Context
### Original Request
User observed HyperFlow command/tool failures in this same repo and requested: “look at the output of the tools and errors and fix them.” Prometheus mode converts this to a decision-complete execution plan.

### Observed Failures
- `hf_read_state` and `hf_write_atomic_spec` reject `.hyperflow/state.json` because `project.testRunners`, `project.linters`, and `project.typecheck` are unrecognized keys under strict `StateSchema`.
- `hf_ingest_prd` with `prdPath: docs/opencode_hyperflow_complete_prd.md`, `targetDir: .`, `allowExternalPrd: false` crashed with `undefined is not an object (evaluating 'p.split')`.
- The attempted `/hf-load-prd` flow found `.hyperflow/prd/source.md` and `.hyperflow/prd/index.json` already existed, then atomization failed when state validation prevented `hf_write_atomic_spec`.

### Interview Summary
- No additional user tradeoff decision is required. The failures are repo-discoverable defects.
- The fix must be test-first and narrow: repair the command/tool path, not redesign HyperFlow.

### Research Findings
- `src/core/schemas/index.ts:104-135` defines strict `StateSchema`; canonical state excludes `testRunners`, `linters`, and `typecheck`.
- `src/core/artifacts/ArtifactRepository.ts:48-62` validates state reads/writes against `StateSchema`.
- Stack/test details belong in `src/adapters/stack-detection.ts:15-26` and `src/core/schemas/index.ts:223-238` (`TestMapSchema`), not canonical state.
- `src/core/schemas/migrations.ts:72-99` lacks a compatibility scrub/migration for stale state keys.
- PRD ingestion path surfaces include `src/tools/prd.ts:141-149`, `src/tools/prd.ts:537-540`, `src/workflows/commands/load-prd.ts:9-18`, `src/agents/prd-ingestor.ts:15-20`, and source/installed OpenCode tool wrappers.
- `src/workflows/commands/load-prd.ts` currently proceeds if state is missing; command instructions require stopping and telling the user to run `/hf-init`.
- `src/assets/opencode/tools/hf_validate_specs.ts` expects `result.valid/result.specs.length`; implementation returns `{ ok, specCount, errors, warnings }`.
- Relevant tests: `tests/core/schemas.test.ts`, `tests/core/artifacts.test.ts`, `tests/workflows/init.test.ts`, `tests/workflows/prd-ingestion.test.ts`, `tests/adapters/stack-detection.test.ts`, `tests/installer/doctor.test.ts`, plus command/installer tests.

### Metis Review (gaps addressed)
- Preserve strict canonical state; do not use passthrough/unknown keys.
- Fix both compatibility for existing invalid state and the writer/source that created invalid future state.
- Define PRD idempotency policy before implementation.
- Verify actual user-facing Windows-style path behavior, not only low-level helpers.
- Avoid fixing only one execution surface (`src` vs generated `.opencode`/assets).

## Work Objectives
### Core Objective
Make `/hf-load-prd docs\opencode_hyperflow_complete_prd.md` and the underlying HyperFlow tools work reliably in this repo after `/hf-init`, including legacy state compatibility and spec-writing/validation.

### Deliverables
- Regression tests for all observed failures.
- State migration/scrub logic for known stale project keys.
- PRD path normalization helper or equivalent safe handling.
- `/hf-load-prd` state precondition fix.
- `hf_validate_specs` wrapper contract fix.
- Verification evidence from targeted tests and full suite.

### Definition of Done (verifiable conditions with commands)
- `bun test tests/core/schemas.test.ts` exits `0`.
- `bun test tests/core/artifacts.test.ts` exits `0`.
- `bun test tests/workflows/prd-ingestion.test.ts` exits `0`.
- `bun test tests/workflows/init.test.ts` exits `0`.
- `bun test tests/installer/doctor.test.ts` exits `0`.
- `bun test` exits `0`.
- A targeted test proves `docs\opencode_hyperflow_complete_prd.md` is accepted as an in-repo PRD path.
- A targeted test proves an external PRD path is rejected when `allowExternalPrd: false`.
- A targeted test proves missing state stops `/hf-load-prd` before ingestion with an instruction to run `/hf-init`.

### Must Have
- TDD: failing regression tests before code changes for each observed defect.
- Canonical state remains strict; stale keys are normalized away through migration/scrub logic.
- Future `/hf-init` or stack detection must not write invalid `StateSchema` keys into `.hyperflow/state.json`.
- Existing `.hyperflow/prd/source.md`, `index.json`, and `extracted-summary.md` may be overwritten only as derived artifacts for the explicitly requested PRD path; no `SPEC-*`, `Q-*`, or `DEC-*` artifacts may be silently overwritten.
- Source assets and installed/generated runtime wrappers must be considered; source-of-truth changes must flow to runtime copies or tests must verify the correct install path.

### Must NOT Have
- Do not add `.passthrough()` or broadly allow unknown keys in `StateSchema`.
- Do not store `testRunners`, `linters`, or `typecheck` in canonical state unless a new explicit architecture decision is made outside this bugfix.
- Do not delete existing `.hyperflow` artifacts.
- Do not refactor unrelated tools, agents, commands, or installer logic.
- Do not install dependencies, run migrations, commit, or deploy.

## Verification Strategy
> ZERO HUMAN INTERVENTION - all verification is agent-executed.
- Test decision: TDD with Bun/Vitest-style existing repo tests.
- QA policy: Every task has agent-executed happy and failure/edge scenarios.
- Evidence: `.sisyphus/evidence/task-{N}-{slug}.{ext}`.

## Execution Strategy
### Parallel Execution Waves
> Target: 5-8 tasks per wave. <3 per wave (except final) = under-splitting.
> Extract shared dependencies as Wave-1 tasks for max parallelism.

Wave 1: Task 1 (state compatibility), Task 2 (PRD path normalization), Task 4 (`hf_validate_specs` wrapper) can run in parallel because they touch separate surfaces.
Wave 2: Task 3 (`/hf-load-prd` command flow) depends on state + PRD path fixes; Task 5 integrates and verifies all surfaces.

### Dependency Matrix (full, all tasks)
| Task | Depends On | Blocks |
|---|---|---|
| 1. Legacy state compatibility fix | None | 3, 5 |
| 2. PRD path normalization fix | None | 3, 5 |
| 3. `/hf-load-prd` command-flow fix | 1, 2 | 5 |
| 4. `hf_validate_specs` wrapper fix | None | 5 |
| 5. Installed surfaces and release verification | 1, 2, 3, 4 | Final Verification |

### Agent Dispatch Summary (wave → task count → categories)
| Wave | Task Count | Categories |
|---|---:|---|
| 1 | 3 | quick, quick, quick |
| 2 | 2 | quick, unspecified-high |

## TODOs
> Implementation + Test = ONE task. Never separate.
> EVERY task MUST have: Agent Profile + Parallelization + QA Scenarios.

- [x] 1. Fix legacy state compatibility while preserving strict canonical state

  **What to do**: First add failing tests proving a v1 `.hyperflow/state.json` containing stale `project.testRunners`, `project.linters`, and `project.typecheck` is accepted and normalized. Prefer `tests/core/schemas.test.ts` for direct migration/schema behavior and `tests/core/artifacts.test.ts` for `ArtifactRepository.readState()`/`writeState()` round-trip behavior. After confirming red, update migration/normalization so known stale keys under `project` are removed before `StateSchema.safeParse()`. Keep `StateSchema` strict. Audit `/hf-init` and stack-detection state writes so only canonical fields are persisted: `name`, `root`, `languages`, `frameworks`, `packageManager`, `ci`, `stackStatus`.
  **Must NOT do**: Do not add `.passthrough()` to `StateSchema`. Do not make stale keys optional canonical properties. Do not assert that canonical state keeps stale keys. Do not alter unrelated state fields or phase names.

  **Recommended Agent Profile**:
  - Category: `quick` - Reason: small schema/migration and test fix.
  - Skills: [`minimal-diff-editor`, `tdd-red-green-refactor`] - write failing tests, then minimal migration patch.
  - Omitted: [`frontend-ui-ux`] - no UI work.

  **Parallelization**: Can Parallel: YES | Wave 1 | Blocks: [3, 5] | Blocked By: []

  **References** (executor has NO interview context - be exhaustive):
  - Schema: `src/core/schemas/index.ts:104-135` - strict `StateSchema` currently rejects unknown project keys.
  - Migration: `src/core/schemas/migrations.ts:72-99` - add pre-parse known-key scrub here or adjacent migration helper.
  - Repository: `src/core/artifacts/ArtifactRepository.ts:48-62` - state read/write validation path.
  - Init flow: `src/workflows/commands/init.ts` - verify generated state remains canonical.
  - Stack detection: `src/adapters/stack-detection.ts:15-26` - source for test runner data, not canonical state.
  - Tests: `tests/core/schemas.test.ts`, `tests/core/artifacts.test.ts`, `tests/workflows/init.test.ts`.

  **Acceptance Criteria** (agent-executable only):
  - [ ] A new test fails before implementation because stale project keys are rejected.
  - [ ] `bun test tests/core/schemas.test.ts` exits `0` after implementation.
  - [ ] `bun test tests/core/artifacts.test.ts` exits `0` after implementation.
  - [ ] `bun test tests/workflows/init.test.ts` exits `0` after implementation.
  - [ ] Tests explicitly assert normalized state has no `project.testRunners`, `project.linters`, or `project.typecheck` keys.
  - [ ] No production code writes `project.testRunners`, `project.linters`, or `project.typecheck` into `.hyperflow/state.json`.

  **QA Scenarios** (MANDATORY - task incomplete without these):
  ```
  Scenario: Legacy state is normalized
    Tool: Bash
    Steps: Run `bun test tests/core/schemas.test.ts tests/core/artifacts.test.ts`.
    Expected: Exit code 0; stale keys are scrubbed in normalized state.
    Evidence: .sisyphus/evidence/task-1-legacy-state-green.log

  Scenario: Fresh init writes canonical state only
    Tool: Bash
    Steps: Run `bun test tests/workflows/init.test.ts`.
    Expected: Exit code 0; state-shape assertion confirms no stale test fields are written.
    Evidence: .sisyphus/evidence/task-1-init-state-canonical.log
  ```

  **Commit**: NO | Message: `fix(state): migrate legacy project test fields` | Files: [`src/core/schemas/migrations.ts`, `src/workflows/commands/init.ts` if needed, `tests/core/schemas.test.ts`, `tests/core/artifacts.test.ts`, `tests/workflows/init.test.ts`]

- [x] 2. Fix safe PRD path normalization and source mapping

  **What to do**: First extend `tests/workflows/prd-ingestion.test.ts` with table-driven coverage for in-repo PRD paths: `docs/opencode_hyperflow_complete_prd.md`, `docs\\opencode_hyperflow_complete_prd.md`, `./docs/opencode_hyperflow_complete_prd.md`, and absolute in-project path. Include explicit rejection for absolute external path when `allowExternalPrd: false`. After confirming red for the broken case, add or update a PRD path normalization helper used by `hf_ingest_prd` and compatible with command/agent ingestion paths. Normalize backslashes for user-supplied relative paths before resolving. Preserve absolute path semantics. Keep outside-root rejection. Ensure `sourcePath` / `sourceRelativePath` use stable repository-relative slash-style output.
  **Must NOT do**: Do not weaken path traversal protection. Do not allow `../` escape paths. Do not require Windows-only runtime to test backslash normalization. Do not use string concatenation for security-sensitive path checks.

  **Recommended Agent Profile**:
  - Category: `quick` - Reason: targeted path helper + workflow test fix.
  - Skills: [`minimal-diff-editor`, `tdd-red-green-refactor`] - table-driven red tests then minimal implementation.
  - Omitted: [`playwright`] - no browser behavior.

  **Parallelization**: Can Parallel: YES | Wave 1 | Blocks: [3, 5] | Blocked By: []

  **References**:
  - PRD tool: `src/tools/prd.ts:141-149` - main path resolution in `hf_ingest_prd`.
  - PRD guard: `src/tools/prd.ts:537-540` - preserve `allowExternalPrd` / inside-root behavior.
  - Command runner: `src/workflows/commands/load-prd.ts:9-18` - caller path handling must remain compatible.
  - Agent wrapper: `src/agents/prd-ingestor.ts:15-20` - caller path handling must remain compatible.
  - Path safety pattern: `src/installer/path-safety.ts:8-34` - safe relative path style to emulate.
  - Tests: `tests/workflows/prd-ingestion.test.ts`.

  **Acceptance Criteria**:
  - [ ] A Windows-style `docs\\...` path test fails before implementation or reproduces the observed crash path.
  - [ ] `bun test tests/workflows/prd-ingestion.test.ts` exits `0` after implementation.
  - [ ] Windows-style `docs\\opencode_hyperflow_complete_prd.md` does not throw `undefined is not an object (evaluating 'p.split')`.
  - [ ] Slash, backslash, dot-relative, and absolute in-project PRD cases pass.
  - [ ] External path rejection remains enforced with `allowExternalPrd: false`.

  **QA Scenarios**:
  ```
  Scenario: In-repo PRD variants ingest successfully
    Tool: Bash
    Steps: Run `bun test tests/workflows/prd-ingestion.test.ts`.
    Expected: Exit code 0; slash, backslash, dot-relative, and absolute in-project PRD cases pass.
    Evidence: .sisyphus/evidence/task-2-prd-path-green.log

  Scenario: Traversal/external path blocked
    Tool: Bash
    Steps: Run rejection cases in `tests/workflows/prd-ingestion.test.ts`.
    Expected: Outside-root path rejects with a clear error and no PRD artifacts are written for that path.
    Evidence: .sisyphus/evidence/task-2-prd-path-reject.log
  ```

  **Commit**: NO | Message: `fix(prd): normalize safe prd input paths` | Files: [`src/tools/prd.ts`, `src/workflows/commands/load-prd.ts` if needed, `src/agents/prd-ingestor.ts` if needed, `tests/workflows/prd-ingestion.test.ts`]

- [x] 3. Align `/hf-load-prd` workflow with state preconditions and idempotency policy

  **What to do**: First add/adjust workflow tests proving `runLoadPrdCommand` requires initialized state before ingestion/atomization. Missing state must return a clear result/message instructing `Run /hf-init first` and must not call `hf_ingest_prd` or write PRD artifacts. Then update `runLoadPrdCommand` to enforce this. Keep initialized-state happy path working with normalized paths and legacy-compatible state. Encode idempotency policy in tests or comments: `hf_ingest_prd` may replace derived `.hyperflow/prd/source.md`, `index.json`, and `extracted-summary.md` for the requested PRD path, but atomization must preserve existing generated artifact IDs and must not silently overwrite `SPEC-*`, `Q-*`, or `DEC-*` files.
  **Must NOT do**: Do not silently proceed without state. Do not delete existing specs/questions/decisions. Do not ask the user during automated test execution.

  **Recommended Agent Profile**:
  - Category: `quick` - Reason: command runner behavior and workflow tests.
  - Skills: [`tdd-red-green-refactor`] - enforce precondition tests first.
  - Omitted: [`frontend-ui-ux`] - no UI work.

  **Parallelization**: Can Parallel: NO | Wave 2 | Blocks: [5] | Blocked By: [1, 2]

  **References**:
  - Command runner: `src/workflows/commands/load-prd.ts:9-18` - currently proceeds if state is null.
  - Command template: `src/assets/opencode/commands/hf-load-prd.md` and `.opencode/commands/hf-load-prd.md` - says stop when state is missing.
  - Tests: `tests/workflows/prd-ingestion.test.ts` - add missing-state command test.
  - Init tests: `tests/workflows/init.test.ts` - initialized state setup pattern.

  **Acceptance Criteria**:
  - [ ] Missing-state `/hf-load-prd` test fails before implementation.
  - [ ] `bun test tests/workflows/prd-ingestion.test.ts` exits `0` after implementation.
  - [ ] Missing-state test proves ingestion is skipped and result recommends `/hf-init`.
  - [ ] Initialized-state test still ingests, atomizes, validates, and advances phase to `PRD_ATOMIZED`.

  **QA Scenarios**:
  ```
  Scenario: Missing state stops before ingest
    Tool: Bash
    Steps: Run `bun test tests/workflows/prd-ingestion.test.ts` with the missing-state test.
    Expected: Exit code 0; no `.hyperflow/prd/source.md` is created and output recommends `/hf-init`.
    Evidence: .sisyphus/evidence/task-3-load-prd-missing-state.log

  Scenario: Initialized project loads PRD
    Tool: Bash
    Steps: Run the existing happy-path PRD ingestion test.
    Expected: PRD source/index/summary are written, specs/questions/decisions are created, and state advances to `PRD_ATOMIZED`.
    Evidence: .sisyphus/evidence/task-3-load-prd-happy.log
  ```

  **Commit**: NO | Message: `fix(workflow): require initialized state before prd load` | Files: [`src/workflows/commands/load-prd.ts`, `tests/workflows/prd-ingestion.test.ts`]

- [x] 4. Fix `hf_validate_specs` wrapper contract and wrapper coverage

  **What to do**: First add a direct wrapper or asset-level test proving the wrapper consumes the actual implementation result shape `{ ok, specCount, errors, warnings }`. If no wrapper test harness exists, add the smallest focused test under the existing tests structure or use installer/static asset assertions. Then update `src/assets/opencode/tools/hf_validate_specs.ts` so it uses `ok` and `specCount` rather than nonexistent `valid` and `specs.length`. If installed `.opencode/tools/hf_validate_specs.ts` is tracked/runtime-relevant in this repo, update it through the same generated asset path or ensure installer tests regenerate it. Locally audit only PRD/state wrappers for the same stale result-shape pattern.
  **Must NOT do**: Do not change `hf_validate_specs` implementation return shape unless broader callers require it. Do not rewrite all tool wrappers. Do not manually edit generated installed files without fixing source assets.

  **Recommended Agent Profile**:
  - Category: `quick` - Reason: small wrapper contract fix.
  - Skills: [`minimal-diff-editor`, `tdd-red-green-refactor`] - add focused test then minimal wrapper patch.
  - Omitted: [`playwright`] - no browser behavior.

  **Parallelization**: Can Parallel: YES | Wave 1 | Blocks: [5] | Blocked By: []

  **References**:
  - Wrapper: `src/assets/opencode/tools/hf_validate_specs.ts` - stale expected fields.
  - Installed wrapper: `.opencode/tools/hf_validate_specs.ts` - runtime copy if tracked/used in this repo.
  - Implementation: `src/tools/prd.ts` - `hf_validate_specs` returns `{ ok, specCount, errors, warnings }`.
  - Installer: `src/installer/install.ts`, `src/installer/template-renderer.ts` - asset copying/generation path.
  - Tests: add to nearest wrapper/asset/installer test file; if none exists, use `tests/installer/install.test.ts` or a focused wrapper contract test.

  **Acceptance Criteria**:
  - [ ] A wrapper/asset test fails before implementation because wrapper reads nonexistent fields.
  - [ ] A test or static assertion proves wrapper output uses `ok` and `specCount` correctly after implementation.
  - [ ] Selected wrapper test exits `0`; if installer test is used, `bun test tests/installer/install.test.ts` exits `0`.
  - [ ] `/hf-load-prd` validation step no longer references nonexistent `result.valid` or `result.specs.length`.

  **QA Scenarios**:
  ```
  Scenario: Wrapper maps successful validation result
    Tool: Bash
    Steps: Run the focused wrapper/installer test selected by the implementer.
    Expected: Wrapper reports success/spec count from `{ ok: true, specCount: N }` without reading undefined fields.
    Evidence: .sisyphus/evidence/task-4-validate-wrapper-success.log

  Scenario: Wrapper maps validation errors
    Tool: Bash
    Steps: Run the focused wrapper/installer test with an invalid spec fixture or mocked result.
    Expected: Wrapper reports errors/warnings from `{ ok: false, errors, warnings }`.
    Evidence: .sisyphus/evidence/task-4-validate-wrapper-error.log
  ```

  **Commit**: NO | Message: `fix(tools): align validate specs wrapper result shape` | Files: [`src/assets/opencode/tools/hf_validate_specs.ts`, `.opencode/tools/hf_validate_specs.ts` if tracked/runtime-relevant, selected tests]

- [x] 5. Verify installed command/tool surfaces and full workflow regression

  **What to do**: Add or update installer/asset tests so `hf-load-prd.md` is installed/copied like `hf-init.md`, and source/runtime wrapper surfaces are consistent. If this repo’s `.opencode` installed copies are tracked and used by OpenCode during local development, ensure they are updated consistently with `src/assets/opencode/*`; otherwise verify install generation copies fixed source assets. Run targeted tests and the full suite. Capture evidence logs.
  **Must NOT do**: Do not introduce manual verification-only acceptance. Do not skip full suite because targeted tests pass. Do not edit unrelated `.opencode` assets.

  **Recommended Agent Profile**:
  - Category: `unspecified-high` - Reason: integration verification across installer/assets/workflow surfaces.
  - Skills: [`workflow-gates`, `failure-log-compressor`] - comprehensive verification and actionable failure summaries.
  - Omitted: [`playwright`] - no browser UI.

  **Parallelization**: Can Parallel: NO | Wave 2 | Blocks: [Final Verification] | Blocked By: [1, 2, 3, 4]

  **References**:
  - Installer: `src/installer/install.ts`, `src/installer/template-renderer.ts` - source-to-installed asset behavior.
  - Command assets: `src/assets/opencode/commands/hf-load-prd.md`, `.opencode/commands/hf-load-prd.md`.
  - Tool assets: `src/assets/opencode/tools/hf_read_state.ts`, `src/assets/opencode/tools/hf_write_state.ts`, `src/assets/opencode/tools/hf_validate_specs.ts`, `.opencode/tools/*.ts` if tracked/runtime-relevant.
  - Tests: `tests/installer/install.test.ts`, `tests/installer/doctor.test.ts`, targeted workflow/core tests.

  **Acceptance Criteria**:
  - [ ] `bun test tests/core/schemas.test.ts` exits `0`.
  - [ ] `bun test tests/core/artifacts.test.ts` exits `0`.
  - [ ] `bun test tests/workflows/prd-ingestion.test.ts` exits `0`.
  - [ ] `bun test tests/workflows/init.test.ts` exits `0`.
  - [ ] `bun test tests/installer/doctor.test.ts` exits `0`.
  - [ ] `bun test` exits `0`.
  - [ ] All evidence files for Tasks 1-5 are present under `.sisyphus/evidence/`.

  **QA Scenarios**:
  ```
  Scenario: Targeted regression suite passes
    Tool: Bash
    Steps: Run `bun test tests/core/schemas.test.ts tests/core/artifacts.test.ts tests/workflows/prd-ingestion.test.ts tests/workflows/init.test.ts tests/installer/doctor.test.ts`.
    Expected: Exit code 0; logs show state migration, PRD path normalization, command precondition, and wrapper contract tests pass.
    Evidence: .sisyphus/evidence/task-5-targeted-regression.log

  Scenario: Full suite passes
    Tool: Bash
    Steps: Run `bun test`.
    Expected: Exit code 0; no unrelated regressions.
    Evidence: .sisyphus/evidence/task-5-full-suite.log
  ```

  **Commit**: NO | Message: `test(workflow): verify load-prd installed surfaces` | Files: [`tests/installer/install.test.ts`, evidence logs]

## Final Verification Wave (MANDATORY — after ALL implementation tasks)
> 4 review agents run in PARALLEL. ALL must APPROVE. Present consolidated results to user and get explicit "okay" before completing.
> **Do NOT auto-proceed after verification. Wait for user's explicit approval before marking work complete.**
> **Never mark F1-F4 as checked before getting user's okay.** Rejection or user feedback -> fix -> re-run -> present again -> wait for okay.
- [x] F1. Plan Compliance Audit — oracle
- [x] F2. Code Quality Review — unspecified-high
- [x] F3. Real Manual QA — unspecified-high
- [x] F4. Scope Fidelity Check — deep

## Commit Strategy
- Do not commit unless explicitly requested by the user.
- If commit is requested after successful verification, make one atomic commit containing tests + implementation.
- Suggested commit message: `fix(hyperflow): repair prd load tool regressions`.
- Stage only files touched by this plan; never stage `.hyperflow/` transient artifacts or `.sisyphus/evidence/` unless the user explicitly wants evidence committed.

## Success Criteria
- The observed state validation error is impossible for known stale keys because migration normalizes them before schema validation.
- Fresh `/hf-init` writes schema-valid state only.
- `/hf-load-prd docs\opencode_hyperflow_complete_prd.md` is covered by automated tests and succeeds after initialization.
- Missing-state `/hf-load-prd` stops with `/hf-init` guidance before writing PRD artifacts.
- `hf_validate_specs` wrapper no longer reads nonexistent result fields.
- Full test suite passes with no unrelated behavior changes.
