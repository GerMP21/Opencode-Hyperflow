> **Status: TARGET — HyperFlow v1.0 on OpenCode 2.**
> This page describes the behaviour HyperFlow will have once the change `v1-parity-opencode-2` is implemented.
> It is written ahead of the code. The **Current shipped state** section at the end of this page states what the released package does today and where the gap is.
> Plan of record: `openspec/changes/v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

# Example: Refactor, Characterization First

`task-api` works. The task controller has grown into the place where every decision goes to die: 800 lines, validation duplicated in four handlers, business logic mixed with HTTP plumbing. The developer wants to split it up **without changing behaviour**.

The ordering rule for this workflow: **no application code changes until characterization tests exist and are judged sufficient to capture current behaviour.** HyperFlow enforces it in the permission layer.

## The target

```text
src/controllers/taskController.ts   812 lines
  createTask()   151 lines   validation + persistence + response shaping
  listTasks()    104 lines   query building + pagination + response shaping
  updateTask()   198 lines   validation + merge + persistence + response
  deleteTask()   143 lines   lookup + authorization + deletion + response
  helpers        216 lines   three copies of the same validation
```

Goal: extract a validator and a service, leave the controller handling HTTP only. Same endpoints, same status codes, same response bodies.

## Step 1 — `/hf-status`

```text
/hf-status
Phase: VERIFIED
Active plan: PLAN-0001
Current task: none
Completed: TASK-0001 … TASK-0012
Blocked: none
Unresolved questions: none (Q-0003 deferred, low risk)
Quality gates: 14 required passing, 2 warnings (coverage 82%, bdd setup-required)
Next recommended action: /hf-ship, or /hf-refactor for a structure change
```

All tests pass, which is the precondition for refactoring at all: you cannot characterise behaviour you cannot currently run.

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## Step 2 — `/hf-refactor`

```text
/hf-refactor Split src/controllers/taskController.ts into a validator and a
             service layer; keep every endpoint's observable behaviour identical.
             Non-goals: no new endpoints, no schema changes, no response shape changes.
```

```text
Preflight: phase VERIFIED · task graph present · target tests pass
Agent: spec-architect → build-engineer
Spec written: SPEC-REFACTOR-0001
  target: src/controllers/taskController.ts
  behaviour contract: every endpoint's status codes, bodies, and headers
  forbidden without approval: any change to observable behaviour
Tasks added: TASK-0013 … TASK-0016 (refactor graph, minimal diffs)
  TASK-0013  characterization tests for the controller's behaviour
  TASK-0014  extract validation into src/validators/taskValidator.ts   ← 0013
  TASK-0015  extract service into src/services/taskService.ts          ← 0013
  TASK-0016  slim the controller, re-check drift                       ← 0014, 0015
Phase: VERIFIED → IMPLEMENTING
```

## Step 3 — the characterization gate

`TASK-0014` is attempted first, because extraction feels like the easy part.

```text
Edit refused — phase IMPLEMENTING, change-workflow: refactor
  Rule: application code is read-only until characterization tests exist for the
        target and are judged sufficient to capture its current behaviour.
  Missing: characterization tests for SPEC-REFACTOR-0001
  Existing tests: 41 integration tests cover the happy paths and the 403 path.
  Not covered as current behaviour: the validation error envelope, pagination
        defaults and bounds, PATCH partial-merge semantics, and header casing.
  Next legal action: write characterization tests, or record a confirmation that
        the existing tests are sufficient
```

The assessment is the interesting part: the suite is not bad, it is just not a specification of *current* behaviour. Four behaviours it never pins down would silently change during extraction, and no test would notice.

## Step 4 — write the characterization tests

```text
/hf-implement TASK-0013
begin_task(TASK-0013)
  targeted test: tests/characterization/task-controller.test.ts — does not exist
  completion will require evidence of a failing run before the passing one
```

The agent writes 14 tests that assert what the code does today, including the parts nobody likes:

```typescript
// tests/characterization/task-controller.test.ts
test("validation failure returns the current error envelope", async () => {
  const res = await post("/tasks", { title: "" }, userA.token);
  expect(res.status).toBe(400);
  expect(res.body).toEqual({
    error: "validation_failed",
    message: "title must not be empty",
    fields: [{ path: "title", code: "too_small" }],
  });
});

test("list defaults to 20 items and caps at 100", async () => {
  const page = await get("/tasks", userA.token);
  expect(page.body.items).toHaveLength(20);
  const capped = await get("/tasks?limit=5000", userA.token);
  expect(capped.body.items).toHaveLength(100);
});

test("PATCH merges only the provided fields", async () => {
  const created = await createTask(userA.token, { title: "a", notes: "keep me" });
  const patched = await patch(`/tasks/${created.id}`, { title: "b" }, userA.token);
  expect(patched.body.notes).toBe("keep me");
});
```

```text
attempt 1  tests/characterization/**  FAIL
  validation envelope: expected `fields` array, received `details` — the test
  documented the intended envelope, not the current one
attempt 2  tests/characterization/**  PASS  14 passed
complete_task(TASK-0013)
  evidence: .hyperflow/verification/TASK-0013-green.log
Sufficiency recorded: 14 characterization tests, 4 previously unpinned behaviours now captured
  (the second attempt is the evidence that the tests describe today, not tomorrow)
Phase: IMPLEMENTING (unchanged)
```

That first failure is the useful one: the agent wrote the envelope it *wanted*, the test caught the difference, and the suite was corrected to record the envelope that exists — `details`, not `fields`.

## Step 5 — extract, in small steps

`TASK-0014` and `TASK-0015` are independent of each other, but both touch the controller, so they run serially — the refactor is not a parallel candidate even when the graph allows it.

```text
/hf-loop
Mode: serial (file overlap: both tasks touch src/controllers/taskController.ts)
TASK-0014  begin → edit → attempts 1–2 → complete
  src/validators/taskValidator.ts created (151 lines removed from the controller)
  characterization: 14 passed · integration: 41 passed
TASK-0015  begin → edit → attempts 1–3 → complete
  src/services/taskService.ts created (302 lines removed)
  characterization: 14 passed · integration: 41 passed
Stopped at: checkpoint (TASK-0016 requires drift detection)
  Next legal action: /hf-implement TASK-0016
```

Each task is a minimal diff against the previous one, and the characterization suite runs after every attempt. Nothing changes observable behaviour, and the tests prove it after each step rather than at the end.

## Step 6 — the drift that was not supposed to happen

`TASK-0016` slims the controller. On the green run, drift detection compares the recorded behaviours before and after:

```text
/hf-implement TASK-0016
Behaviour drift: 1 of 23 compared behaviours changed
  - PATCH /tasks/:id response: `updatedAt` was epoch milliseconds,
    is now an ISO 8601 string (the service normalises timestamps)
Evidence:
  tests/characterization/** (14) · tests/integration/** (41)
  .hyperflow/verification/behavior-drift.md
Refused: the run cannot complete with unapproved drift.
  Approval required: allow behaviour change during refactor
  Behaviour named: PATCH /tasks/:id `updatedAt` representation
```

This is the moment the workflow earns its keep. The change is defensible — ISO timestamps are better — but it is a behaviour change hiding inside a refactor, and the run is not allowed to report "zero drift" and move on.

The developer decides to keep it:

```text
Approval granted: allow behaviour change during refactor
  Behaviour: PATCH /tasks/:id `updatedAt` representation (epoch ms → ISO 8601)
  Linked to: SPEC-REFACTOR-0001, run RUN-0007
```

```text
complete_task(TASK-0016)
  evidence: .hyperflow/verification/TASK-0016-green.log
  drift: 1 approved, 0 unapproved
  .hyperflow/verification/behavior-drift.md updated
Phase: IMPLEMENTING → IMPLEMENTED
```

The drift evidence now reports **1 approved change**, not zero. A reader six months later sees what changed and who allowed it. Had the developer wanted pure behaviour preservation, the fix would have been to revert the timestamp normalisation instead of approving it.

## Step 7 — `/hf-verify`

```text
/hf-verify
Phase: IMPLEMENTED → VERIFYING
Gate                              Status      Note
stackKnown                        pass
specsAtomic                       pass        SPEC-REFACTOR-0001 complete
tasksAtomic                       pass        4 refactor tasks, done conditions present
unitTestsPass                     pass        118 passed
typecheckPasses                   pass
lintPasses                        pass
coverageMinimum                   warn        84% (threshold 80, not required)
bddPasses                         setup-required  no BDD suite configured
fuzzSmokePasses                   setup-required  no fuzz harness configured
ablationSensitive                 pass        ABL-0006 (validator and service paths)
securityReviewPasses              pass        read-only review, no modification
specDrift                         pass        0 drifting items (maximum 0)
behaviorDriftForRefactor          pass        1 item, approved (maximum 0 unapproved)
browser e2e                       setup-required  no browser suite configured
… (16 records in total)
Overall: PASSED
Phase: VERIFYING → VERIFIED
```

`behaviorDriftForRefactor` passes because the maximum applies to **unapproved** drift. The report shows the approved item and its approval, so the pass is not silent.

## Step 8 — `/hf-review`

```text
/hf-review
Wrote .hyperflow/verification/review.md
Findings: 3
  - SPEC-REFACTOR-0001: the controller no longer imports the database driver,
    but src/services/taskService.ts still shapes HTTP error bodies — the
    extraction stopped one layer short. Evidence: src/services/taskService.ts:88
  - test quality: characterization tests assert the envelope field-by-field;
    a future envelope change will need 6 edits, by design. Evidence:
    tests/characterization/task-controller.test.ts
  - maintainability: the duplicate validation is gone; 3 copies → 1.
    Evidence: .hyperflow/ablation/ABL-0006.json
Behavior drift: 1 approved change (PATCH `updatedAt`), 0 unapproved
Phase: VERIFIED (unchanged)
```

The review is grounded in files and artifacts, and it says plainly that the refactor achieved its goal and stopped short of a second one.

## Step 9 — `/hf-handoff`

```text
/hf-handoff
Phase: VERIFIED → HANDOFF_READY
Wrote .hyperflow/handoff.md
  phase: HANDOFF_READY
  completed this run: TASK-0013 … TASK-0016
  decisions: none new (the drift approval is recorded against RUN-0007)
  changed files: 6 (1 controller shrunk, 2 modules created, 1 test file added,
                 2 import sites updated)
  behaviour: preserved except PATCH `updatedAt`, approved
  known failures: none
  next action: /hf-ship
```

## What the developer ends up with

```text
before                                    after
src/controllers/taskController.ts  812    src/controllers/taskController.ts  201
                                          src/validators/taskValidator.ts    118
                                          src/services/taskService.ts        302

.hyperflow/
├── specs/SPEC-REFACTOR-0001.md           the goal, the behaviour contract, non-goals
├── tasks.json                            TASK-0013 … TASK-0016 completed
├── verification/
│   ├── behavior-drift.md                 23 behaviours compared, 1 approved change
│   ├── TASK-0013-green.log               characterization suite evidence
│   ├── TASK-0016-green.log               final task evidence
│   └── review.md                         3 cited findings
├── ablation/ABL-0006.json                sensitivity of the extracted paths
├── quality-report.json                   16 gate records, 0 failures
├── audit.log                             start, characterization recorded, drift approval, outcome
└── handoff.md                            continuation summary

tests/characterization/task-controller.test.ts   14 new tests, kept permanently
```

The characterization suite stays in the repository. It is the baseline the next refactor of this area will compare against.

## Current shipped state

| Area | Released today | Target (v1.0) |
|---|---|---|
| `/hf-refactor` | No implementation module; a template describes the workflow | Writes the refactor spec, the task graph, and runs the characterization-first lifecycle |
| The characterization gate | Asked for in the template; nothing refuses a premature edit | The permission layer refuses app-code edits until characterization tests exist and are judged sufficient |
| Behaviour drift | Not produced | `.hyperflow/verification/behavior-drift.md` with per-behaviour evidence, and an approval path for intended changes |

## See also

- [Command Reference](../docs/commands.md) — `/hf-refactor` preconditions, artifacts, and refusals
- [Safety and approvals](../docs/safety.md) — the behaviour-change approval kind and its scope
- [Bugfix Workflow](bugfix-workflow.md) — the same discipline for a defect
