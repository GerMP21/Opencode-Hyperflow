> **Status: TARGET — HyperFlow v1.0 on OpenCode 2.**
> This page describes the behaviour HyperFlow will have once the change `v1-parity-opencode-2` is implemented.
> It is written ahead of the code. The **Current shipped state** section at the end of this page states what the released package does today and where the gap is.
> Plan of record: `openspec/changes/v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

# Example: Greenfield Project, PRD to Release

This is one developer's run through a new project: a task-management API, built from a PRD, verified, and handed off. Every command below is a real step in the v1.0 sequence. Every artifact named is one that lands on disk.

## The setup

Maya is building `task-api`: Express on Node.js, TypeScript, PostgreSQL, Vitest — the stack the PRD's technical appendix names. Her Git repository holds `docs/prd.md` and a scaffold: a `package.json` with `express`, `pg` and `vitest` declared plus lint, typecheck, test and coverage scripts, a `tsconfig.json`, a `vitest.config.ts`, and an empty `src/`. No application code yet.

```bash
npm install --save-dev opencode-hyperflow
npx opencode-hyperflow install
opencode
```

The installer writes the 16 agent definitions into `.opencode/agents/`, a two-file plugin folder at `.opencode/plugins/hyperflow/` that re-exports the package, and the plugin entry in `opencode.json`. It installs no command or skill files: the 21 commands and their prompt bodies arrive with the plugin.

## Step 1 — `/hf-init`

```text
/hf-init
```

Preflight passes in `EMPTY`, which is the only thing it needs. Then:

```text
Phase: EMPTY → INITIALIZED
Stack detected: TypeScript · Node.js 20 · Express · PostgreSQL · Vitest
Conventions detected: src/ layout, npm scripts, vitest.config.ts
Stack decision recorded: DEC-0001
Quality gates written: 16 (14 required, 2 optional)
Doctor: plugin registered · test command found · lint command found
Phase: INITIALIZED → STACK_SELECTED
Next legal action: /hf-load-prd
```

On disk:

```text
.hyperflow/state.json
.hyperflow/quality-gates.json
.hyperflow/handoff.md
.hyperflow/audit.log
.hyperflow/decisions/DEC-0001.md
.hyperflow/{prd,specs,questions,decisions,plans,verification}/   (empty)
```

Nothing was written into `src/`. Maya has not written a line of code, and the project already knows its stack, its gates, and where it is.

## Step 2 — `/hf-load-prd docs/prd.md`

```text
/hf-load-prd docs/prd.md
```

```text
Phase: STACK_SELECTED → PRD_CAPTURED → PRD_ATOMIZED
Source copied: .hyperflow/prd/source.md
Section index: .hyperflow/prd/index.json (14 sections → 12 artifacts)
Specs written:  SPEC-0001 … SPEC-0008
Questions written: Q-0001, Q-0002, Q-0003
Blocking questions: Q-0001 (authentication mechanism), Q-0002 (ownership model)
Low-risk question: Q-0003 (default page size)
Next legal action: /hf-clarify
```

The eight specs are separate files, not one document:

| Spec | Covers |
|---|---|
| `SPEC-0001` | Authentication: register, log in, issue a token |
| `SPEC-0002` | Create a task |
| `SPEC-0003` | List tasks, with pagination |
| `SPEC-0004` | Update a task |
| `SPEC-0005` | Delete a task |
| `SPEC-0006` | Input validation and the error envelope |
| `SPEC-0007` | Ownership and authorization |
| `SPEC-0008` | Health endpoint and request logging |

Each one carries problem, users, goals, requirements, non-goals, constraints, acceptance criteria, and edge cases. `SPEC-0003` says pagination is required but does not say by what; that gap is `Q-0003`, not an invented answer.

## Step 3 — `/hf-clarify`

```text
/hf-clarify
```

```text
Q-0001  How should sessions be represented?
        → answer: JWT, 24 h expiry, HS256, secret from the environment
        → DEC-0002
Q-0002  Are tasks private to a user or shared within a team?
        → answer: private to the owning user for v1
        → DEC-0003, SPEC-0007 updated
Q-0003  Default page size?
        → defer: risk low, does not block specs, stack, or an approval
        → Q-0003 marked deferred (low risk)

Spec set: 8 complete, 0 blocking questions remaining
Spec approval requested for SPEC-0001 … SPEC-0008
```

Maya approves the spec set in the prompt. The kernel records the approval and moves the project.

```text
Phase: PRD_ATOMIZED → SPEC_DRAFTED → SPEC_CONFIRMED
Next legal action: /hf-plan
```

In an earlier session, she tried `/hf-plan` before answering `Q-0001` and got a refusal instead:

```text
Phase: SPEC_DRAFTED
Blocked by:
  - open question Q-0001 (blocking): authentication mechanism
  - spec approval not recorded
Next legal action: /hf-clarify
```

Nothing changed on disk. Repeating the same `/hf-plan` gives the same two lines.

## Step 4 — `/hf-plan`

```text
/hf-plan
```

```text
Phase: SPEC_CONFIRMED → PLAN_DRAFTED
Plan written:        .hyperflow/plans/PLAN-0001.md
Architecture:        .hyperflow/architecture/ARCH-0001.md
Contracts:           .hyperflow/contracts/ (API contract, data model)
Risk register:       4 risks (2 high: authorization bypass, migration ordering)
Spec coverage:       8 of 8 specs mapped to components
Decisions applied:   DEC-0001, DEC-0002, DEC-0003
Plan approval requested
```

Maya reads `ARCH-0001.md`, disagrees with the repository layer, and runs:

```text
/hf-plan
Phase: PLAN_DRAFTED
Blocked by: plan is drafted and awaiting approval; feedback goes through /hf-replan
Next legal action: /hf-replan <feedback>
```

She approves instead — `POST /tasks` creating the record before validating is a detail she can live with — and the phase becomes `PLAN_CONFIRMED`, with `.hyperflow/active-plan.md` written for the first time.

## Step 5 — `/hf-tasks`

```text
/hf-tasks
```

```text
Phase: PLAN_CONFIRMED → TASKS_READY
Tasks: 11 written to .hyperflow/tasks.json
Graph: .hyperflow/task-dag.mmd
Dependency check: 0 unknown references, 0 cycles
Coverage check: every spec maps to at least one task
```

The graph is what makes the rest of the run safe:

| Task | Work | Depends on | Parallelizable |
|---|---|---|---|
| `TASK-0001` | Scaffold the app, health endpoint | — | no |
| `TASK-0002` | Database connection and migrations | 0001 | yes |
| `TASK-0003` | Task model and repository | 0002 | no |
| `TASK-0004` | JWT issuance and verification | 0001 | yes |
| `TASK-0005` | Authorization middleware | 0003, 0004 | no |
| `TASK-0006` | `POST /tasks` | 0003, 0005 | yes |
| `TASK-0007` | `GET /tasks` with pagination | 0003, 0005 | yes |
| `TASK-0008` | `PATCH /tasks/:id` | 0006 | no |
| `TASK-0009` | `DELETE /tasks/:id` | 0006 | no |
| `TASK-0010` | Validation and error envelope | 0006, 0007 | no |
| `TASK-0011` | Contract check against the API contract | 0010 | no |

Each task carries its done condition, its spec identifiers, and its expected test kinds (unit, integration). `TASK-0002` and `TASK-0004` are the only pair that can start together, and their file sets do not overlap.

## Step 6 — `/hf-testmap`

```text
/hf-testmap
```

```text
Phase: TASKS_READY → TEST_STRATEGY_READY
Test map: .hyperflow/test-map.json
  unit         vitest run tests/unit
  integration  vitest run tests/integration
  coverage     vitest run --coverage
  lint         npm run lint
  typecheck    tsc --noEmit
  bdd          not configured (setup-required)
  fuzz         not configured (setup-required)
  browser e2e  framework: none · command: none · prerequisite: Playwright (needs approval)
Gates written: .hyperflow/quality-gates.json
  required: stackKnown, specsAtomic, openQuestionsResolved, planApproved,
            tasksAtomic, testsExist, unitTestsPass, typecheckPasses,
            lintPasses, ablationSensitive, securityReviewPasses, specDrift
  optional: coverageMinimum (threshold 80), bddPasses, fuzzSmokePasses,
            behaviorDriftForRefactor (maximum 0 unapproved), browser e2e
```

Nothing was installed. The browser slot records the command that would run and the dependency that is missing; it does not fetch Playwright.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## Step 7 — `/hf-implement TASK-0001`

```text
/hf-implement TASK-0001
```

```text
Preflight: phase TEST_STRATEGY_READY · plan approved · stack known · 0 dependencies
Agent: build-engineer
begin_task(TASK-0001)
  targeted test: tests/unit/health.test.ts — does not exist
  RED required: test must be observed failing before code is written
```

The agent writes the test, fails it, writes the handler, and the lifecycle tool records the run:

```text
attempt 1  tests/unit/health.test.ts  FAIL  (404, expected 200)
RED recorded
attempt 2  tests/unit/health.test.ts  PASS
complete_task(TASK-0001)
  related suite: 3 passed
  evidence: .hyperflow/verification/TASK-0001-attempt-2.log
  task status: completed
Phase: TEST_STRATEGY_READY → IMPLEMENTING
```

Maya then tries to skip ahead:

```text
/hf-implement TASK-0006
Phase: IMPLEMENTING
Blocked by:
  - TASK-0006 depends on TASK-0005 (pending) and TASK-0003 (pending)
Next legal action: /hf-next
```

No code was touched. The dependency order is not advice.

## Step 8 — `/hf-loop`

```text
/hf-loop
```

```text
Tasks selected: TASK-0002, TASK-0004  (disjoint files, all dependencies complete)
Mode: parallel (concurrency limit 2)
  TASK-0002 → isolated copy · merged first (deterministic order)
  TASK-0004 → isolated copy · merged second
  TASK-0003 completed
  TASK-0005 completed
Tasks selected: TASK-0006, TASK-0007  (disjoint files)
  TASK-0006 → isolated copy · merged first
  TASK-0007 → isolated copy · merged second
TASK-0008 completed
TASK-0009 completed
Stopped at: approval checkpoint
  Blocking action: install dependency `zod` for TASK-0010 validation
  Approval requested: install dependency (zod)
  Handoff updated: .hyperflow/handoff.md
```

```text
The permission prompt shows: install dependency · zod · scoped to package.json,
package-lock.json.
```

Maya approves it — a grant, not a command — and reruns:

```text
/hf-loop
```

The grant is recorded as an approval of kind `install dependency` and survives the session. The loop resumes from the scheduler results artifact in `.hyperflow/scheduler/` — it does not re-run the nine completed tasks.

```text
TASK-0010 completed
TASK-0011 begin_task → PASS  (the targeted test already passes)
  Refused: no failing test observed for TASK-0011
  Task marked blocked with the refusal recorded
Stopped at: blocker
  TASK-0011 targets a contract check that passes without new code.
  Next legal action: /hf-implement TASK-0011 after re-scoping the task, or /hf-replan
```

Maya re-scopes `TASK-0011` (the contract check needs a negative case to be meaningful), and `/hf-loop` finishes it. The loop stops at a boundary rather than inventing work.

```text
Phase: IMPLEMENTING → IMPLEMENTED
```

## Step 9 — `/hf-verify`

```text
/hf-verify
```

```text
Phase: IMPLEMENTED → VERIFYING
Gate                              Status      Evidence
stackKnown                        pass        .hyperflow/state.json
specsAtomic                       pass        8 specs, 8 with acceptance criteria
openQuestionsResolved             pass        Q-0003 deferred (low risk)
planApproved                      pass        approval recorded 2026-11-14
tasksAtomic                       pass        11 tasks, all with done conditions
testsExist                        pass        26 test files
unitTestsPass                     pass        118 passed
typecheckPasses                   pass        tsc --noEmit
lintPasses                        pass        npm run lint
coverageMinimum                   warn        78% (threshold 80, not required)
bddPasses                         setup-required  no BDD suite configured
fuzzSmokePasses                   setup-required  no fuzz harness configured
ablationSensitive                 FAIL        1 surviving mutant: src/routes/list.ts:27
securityReviewPasses              pass        .hyperflow/verification/security-review.md
specDrift                         pass        0 drifting items (maximum 0)
behaviorDriftForRefactor          setup-required  not a refactor run
browser e2e                       setup-required  no browser suite configured

Overall: FAILED (1 required gate failing)
Report:  .hyperflow/quality-report.json
Phase:   VERIFYING (did not enter VERIFIED)
```

The gate that failed is the one Maya would have argued with. The ablation removed the `limit` clamp in `GET /tasks` and the test still passed:

```text
/hf-ablate src/routes/list.ts
Surviving mutant: line 27 · removed upper bound on limit
Tests that did not notice: tests/integration/list.test.ts › paginates results
Mode: AST (TypeScript compiler API)
Source restored: src/routes/list.ts (unchanged, verified by hash)
Evidence: .hyperflow/ablation/ABL-0003.json
```

She adds the case (`?limit=5000` must be capped at the configured maximum), then re-verifies:

```text
/hf-verify
ablationSensitive    pass    .hyperflow/ablation/ABL-0004.json
coverageMinimum      warn    81% (threshold 80, not required)
Overall: PASSED
Phase: VERIFYING → VERIFIED
```

The coverage gate improved on its own, and it still would not have blocked: it is not required. The report says so, in the warnings section.

## Step 10 — `/hf-review`

```text
/hf-review
```

```text
Read-only. Wrote .hyperflow/verification/review.md
Findings: 3
  - SPEC-0006: the error envelope returns `message` for validation failures but
    `error` for 404s — evidence: tests/integration/errors.test.ts:41
  - TASK-0007: the new limit-cap test asserts the item count but not the status
    code, so a 500 would still pass — evidence: tests/integration/list.test.ts:58
  - ARCH-0001: the repository interface is declared but TASK-0003 calls the
    driver directly — evidence: src/repositories/tasks.ts:12
Unverified observations: 1 (token expiry is not tested; no evidence either way)
Phase: VERIFIED (unchanged)
```

The review advanced nothing and changed no code. Two of the three findings are real and cheap to fix; the third is a note for the next plan. None of them blocks shipping — the gates do that, and the gates are green.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## Step 11 — `/hf-ship`

```text
/hf-ship
Phase: VERIFIED
Blocked by:
  - working tree has 4 uncommitted paths:
      src/routes/list.ts, tests/integration/list.test.ts,
      .hyperflow/tasks.json, .hyperflow/quality-report.json
  - shipping from a dirty tree requires explicit confirmation
```

Maya commits (the commit approval is requested and granted), then:

```text
/hf-ship
Phase: VERIFIED → SHIP_READY
Required gates: 12 of 12 passing (coverage 81% is a warning, not a blocker)
CI provider detected: GitHub Actions
Artifacts:
  .hyperflow/ci/github-actions.yml    install · lint · typecheck · unit · integration
                                      · build · coverage · security
  .hyperflow/release.md               v0.1.0 · initial release · links to both checklists
  .hyperflow/rollback.md              redeploy previous image, revert migration 0003
  migration checklist                 linked from release.md
  observability checklist             linked from release.md
Instructions (not executed):
  - tag v0.1.0                      requires approval: commit
  - publish the package             requires approval: deploy
  - deploy to production            requires approval: deploy; denied by default
No tag, commit, push, publish, release, or deployment was performed.
```

The generated pipeline contains no deploy job. The three instructions are text in `release.md`, and each names the approval it needs. Even if a deploy approval were granted, deployment stays denied — a deploy grant is recorded and has no effect.

## Step 12 — `/hf-handoff`

```text
/hf-handoff
Phase: SHIP_READY → HANDOFF_READY
Wrote: .hyperflow/handoff.md
  phase: HANDOFF_READY · plan: PLAN-0001 · gates: 14 required passing
  completed: TASK-0001 … TASK-0011
  pending: none · blocked: none
  changed files: 34
  test commands: unit, integration, coverage, lint, typecheck
  known failures: none
  open review findings: 3 (2 to fix before the next release, 1 deferred)
  next action: address the review findings, then /hf-verify and /hf-ship again
```

A fresh session can open `.hyperflow/handoff.md` and continue without reading a single earlier message.

## What Maya ends up with

```text
.hyperflow/
├── state.json                  HANDOFF_READY
├── quality-gates.json          16 gates
├── quality-report.json         16 gate records, 2 warnings, 0 failures
├── tasks.json                  11 tasks, all completed
├── task-dag.mmd                the graph that ordered them
├── test-map.json               test kinds, commands, browser slot
├── active-plan.md              PLAN-0001
├── handoff.md                  continuation summary
├── audit.log                   every transition and approval
├── prd/source.md               the PRD, unchanged
├── prd/index.json              14 sections → 12 artifacts
├── specs/                      SPEC-0001 … SPEC-0008
├── questions/                  Q-0001 … Q-0003 (Q-0003 deferred)
├── decisions/                  DEC-0001 … DEC-0003
├── plans/PLAN-0001.md
├── architecture/ARCH-0001.md
├── contracts/                  API contract, data model
├── verification/               test logs, coverage.json, security-review.md,
│                               review.md, ABL evidence
├── ablation/                   ABL-0003, ABL-0004
├── ci/github-actions.yml
├── release.md · rollback.md · migration checklist · observability checklist
├── scheduler/                  the parallel run's results
└── telemetry/                  events and summary
```

Plus `.opencode/agents/` with the 16 agents, `src/` with the API, and `tests/` with 26 test files. Nothing in `.hyperflow/` is hidden state: it is all committable and diffable.

## Current shipped state

| Area | Released today | Target (v1.0) |
|---|---|---|
| The command sequence | 14 of the 21 steps above have an implementation; `implement`, `next`, `loop`, `ship`, `handoff`, `bugfix`, `refactor` have no module | All 21 steps run as described |
| Preflight and refusals | The command templates ask the model to check order; nothing refuses in code | Every refusal above is produced before a model turn, with state unchanged |
| Phase progression | Command modules write the phase directly; `SHIP_READY` and `HANDOFF_READY` are unreachable | Each step advances only through the kernel; all 21 phases reached |
| Gates | 11 of the 16 gates are evaluated; three of them judge file existence rather than records | All 16 evaluated with evidence, thresholds, and setup-required reporting |

## See also

- [Command Reference](../docs/commands.md) — every command's preconditions, artifacts, and refusals
- [Bugfix Workflow](bugfix-workflow.md) — the same discipline for a defect
- [Refactor Workflow](refactor-workflow.md) — the same discipline for a structure change
