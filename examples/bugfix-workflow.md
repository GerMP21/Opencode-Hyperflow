> **Status: TARGET — HyperFlow v1.0 on OpenCode 2.**
> This page describes the behaviour HyperFlow will have once the change `v1-parity-opencode-2` is implemented.
> It is written ahead of the code. The **Current shipped state** section at the end of this page states what the released package does today and where the gap is.
> Plan of record: `openspec/changes/v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

# Example: Bugfix, Regression Test First

`task-api` is live. It was built through the [greenfield journey](greenfield-workflow.md) and is in `HANDOFF_READY`. A user reports that they can delete someone else's task.

The whole point of this page is the ordering: **no application code changes until a regression test has been observed failing.** HyperFlow enforces that in the permission layer, not in prose.

## The report

```text
Severity: Critical
Title: Authorization bypass in DELETE /tasks/:id

Steps to reproduce:
  1. Log in as user A, create a task → 201, task 8f2c…
  2. Log in as user B
  3. DELETE /tasks/8f2c… with B's token
  4. Response: 200 {"success":true} — the task is gone

Expected: 403 and the task still exists
Actual:   200 and the task is deleted
```

## Step 1 — `/hf-status`

```text
/hf-status
Phase: HANDOFF_READY
Active plan: PLAN-0001 (11 of 11 tasks completed)
Current task: none
Completed: TASK-0001 … TASK-0011
Blocked: none
Unresolved questions: none (Q-0003 deferred, low risk)
Quality gates: 14 required passing, 2 warnings (coverage 81%, bdd setup-required)
Next recommended action: /hf-bugfix for a defect, /hf-refactor for a structure change
```

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

## Step 2 — `/hf-bugfix`

```text
/hf-bugfix DELETE /tasks/:id returns 200 for a task owned by another user;
           expected 403 and no deletion. Repro steps in the report.
```

```text
Preflight: phase HANDOFF_READY · task graph present · stack known
Agent: spec-architect → build-engineer
Spec written: SPEC-BUG-0001 (bug spec, linked to the report)
  expected behaviour: deleting a task you do not own returns 403 and leaves it intact
  traceability id: SPEC-BUG-0001
Question written: Q-0004 — should admins be able to delete any task in v1?
Answer recorded:  no → DEC-0004 — no admin override in v1; ownership is absolute
Regression expectation: tests/integration/authz.test.ts
Task added: TASK-0012 (fix authorization on DELETE), linked to SPEC-BUG-0001
Affected files: src/routes/delete.ts, src/middleware/authorize.ts
Phase: HANDOFF_READY → IMPLEMENTING
```

`Q-0004` is not decoration: without it, the fix is ambiguous, and an ambiguous fix is how the bypass happened.

## Step 3 — the ordering constraint

The agent tries the obvious thing first: open `src/routes/delete.ts` and add the ownership check.

```text
Edit refused — phase IMPLEMENTING, change-workflow: bugfix
  Rule: application code is read-only until a regression test reproducing
        SPEC-BUG-0001 has been observed failing.
  Missing: a failing regression test traceable to SPEC-BUG-0001
  Next legal action: write the regression test, then run it against unmodified code
```

Note what did **not** happen: no file was written, the phase did not move, and the refusal names the artifact that would unblock it. The same edit attempted again produces the same refusal.

## Step 4 — the regression test must fail first

The agent writes the test, naming the bug spec in the test file so the link is checkable in both directions:

```typescript
// tests/integration/authz.test.ts
// Regression for SPEC-BUG-0001: cross-user deletion must be forbidden.
test("user B cannot delete user A's task", async () => {
  const task = await createTask(userA.token, { title: "A's task" });

  const response = await del(`/tasks/${task.id}`, userB.token);

  expect(response.status).toBe(403);
  expect(await getTask(task.id)).not.toBeNull();
});
```

First run — and a refusal that is the whole reason this workflow exists:

```text
attempt 1  tests/integration/authz.test.ts  PASS
Refused: the regression test passes against unmodified code.
  The reported behaviour was not reproduced, so there is nothing to prove and
  nothing to fix. Application code stays read-only.
  Note: this test logs in as user A for the DELETE call; it does not exercise
        cross-user access.
```

The test was wrong, not the bug. The agent corrects it to send `userB.token`, reruns it, and gets the failure that matches the report:

```text
attempt 2  tests/integration/authz.test.ts  FAIL
  expected 403, received 200
  task was deleted: getTask() returned null
RED recorded against SPEC-BUG-0001
  evidence: .hyperflow/verification/SPEC-BUG-0001-red.log
```

Now — and only now — the edit is permitted.

## Step 5 — the fix

The fix touches authorization code, so a second precondition applies on top of the red phase:

```text
Edit refused — security-critical path
  Rule: changes to src/middleware/authorize.ts require the approval
        "modify security-critical code", scoped to that file.
  Missing: approval
```

The permission prompt names the file and the reason. Once granted, the edit proceeds:

```typescript
// src/middleware/authorize.ts
export async function requireTaskOwner(req, res, next) {
  const task = await getTask(req.params.id);
  if (task === null) return res.status(404).json({ error: "not found" });
  if (task.ownerId !== req.user.id) return res.status(403).json({ error: "forbidden" });
  next();
}
```

```text
attempt 3  tests/integration/authz.test.ts  PASS
related suite  tests/integration/**  FAIL
  1 failure: delete.test.ts › "deletes own task" expected 204, received 403
```

The fix broke a legitimate path. That is a repair, not a new task:

```text
attempt 4  repair: middleware ran after the handler for the 204 route
           (route ordering) — tests/integration/**  PASS  41 passed
complete_task(TASK-0012)
  red evidence:   .hyperflow/verification/SPEC-BUG-0001-red.log
  green evidence: .hyperflow/verification/TASK-0012-green.log
  attempts: 4 total — 1 discarded test, 1 red run, 1 failed repair, 1 green run
  task status: completed
Phase: IMPLEMENTING → IMPLEMENTED
```

Four attempts total, but only one *failed repair*: the repair bound counts failed repairs, not test runs, and this task used one of its three.

## Step 6 — prove the test catches the fix

The PRD asks for ablation to confirm that the tests catch the repaired behaviour, so the fix is not accepted on a green run alone:

```text
/hf-ablate src/middleware/authorize.ts
Selection: the ownership comparison (critical behaviour)
Mode: AST (TypeScript compiler API)
Mutation: negate `task.ownerId !== req.user.id`
Tests run: tests/integration/authz.test.ts, tests/integration/delete.test.ts
Result: 3 failures — the regression test fails without the check
Source restored: src/middleware/authorize.ts (hash verified)
Evidence: .hyperflow/ablation/ABL-0005.json
```

If the regression test had passed with the check removed, the fix would be unproven and `ablationSensitive` would fail the next verification.

## Step 7 — `/hf-verify`

```text
/hf-verify
Phase: IMPLEMENTED → VERIFYING
Gate                              Status      Note
specsAtomic                       pass        SPEC-BUG-0001 has acceptance criteria
tasksAtomic                       pass        TASK-0012 has a done condition and test kinds
unitTestsPass                     pass        118 passed
typecheckPasses                   pass
lintPasses                        pass
coverageMinimum                   warn        82% (threshold 80, not required)
securityReviewPasses              pass        .hyperflow/verification/security-review.md
ablationSensitive                 pass        ABL-0005
specDrift                         pass        0 drifting items (maximum 0)
behaviorDriftForRefactor          setup-required  not a refactor run
bddPasses                         setup-required  no BDD suite configured
fuzzSmokePasses                   setup-required  no fuzz harness configured
browser e2e                       setup-required  no browser suite configured
… (16 records in total)
Overall: PASSED
Phase: VERIFYING → VERIFIED
Report: .hyperflow/quality-report.json
```

The security review is read-only and its output is cited by the gate; it did not modify the fix it reviewed.

## Step 8 — `/hf-review`

```text
/hf-review
Wrote .hyperflow/verification/review.md
Findings: 2
  - SPEC-BUG-0001: the regression test asserts the 403 path but not that a
    missing task still returns 404 — evidence: tests/integration/authz.test.ts:22
  - regression quality: the wrong first test (attempt 1) was caused by the
    fixture helper defaulting to the owner's token — evidence:
    .hyperflow/verification/SPEC-BUG-0001-red.log
Phase: VERIFIED (unchanged)
```

Two evidence-cited findings, not a paragraph of opinion. Fixing the fixture default is a small follow-up task, not a blocker.

## Step 9 — `/hf-handoff`

```text
/hf-handoff
Phase: VERIFIED → HANDOFF_READY
Wrote .hyperflow/handoff.md
  phase: HANDOFF_READY
  completed this run: TASK-0012
  decisions: DEC-0004 (no admin override in v1)
  changed files: src/middleware/authorize.ts, src/routes/delete.ts,
                 tests/integration/authz.test.ts
  known failures: none
  open findings: 2 (see review.md)
  next action: /hf-ship after addressing the 404 assertion
```

## What the developer ends up with

```text
.hyperflow/
├── specs/SPEC-BUG-0001.md          the bug, its expected behaviour, the traceability id
├── questions/Q-0004.md             resolved by DEC-0004
├── decisions/DEC-0004.md           no admin override in v1
├── tasks.json                      TASK-0012 completed, linked to SPEC-BUG-0001
├── verification/
│   ├── SPEC-BUG-0001-red.log       the observed failure against unmodified code
│   ├── TASK-0012-green.log         the passing run and the related suite
│   ├── review.md                   2 cited findings
│   └── security-review.md          the read-only security gate evidence
├── ablation/ABL-0005.json          proof the test catches the repaired behaviour
├── quality-report.json             16 gate records, 0 failures
├── audit.log                       start, red grant, edit grant, outcome
└── handoff.md                      continuation summary
```

Plus the fix in `src/` and the regression test that stays in the suite for good.

## Current shipped state

| Area | Released today | Target (v1.0) |
|---|---|---|
| `/hf-bugfix` | No implementation module; a template describes the workflow | Writes the bug spec, the linked task, and runs the regression-first lifecycle |
| The ordering constraint | Asked for in the template; nothing refuses a premature edit | The permission layer refuses app-code edits until a regression test traceable to the bug spec has failed |
| Evidence | Not recorded per bug | Red and green evidence, bug-spec traceability, and ablation proof on disk |

## See also

- [Command Reference](../docs/commands.md) — `/hf-bugfix` preconditions, artifacts, and refusals
- [Safety and approvals](../docs/safety.md) — the ten approval kinds, including security-critical code
- [Refactor Workflow](refactor-workflow.md) — the same discipline for a structure change
