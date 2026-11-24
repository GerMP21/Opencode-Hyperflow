# Tasks

## 1. Scheduler execution primitives

- [x] 1.1 Add an optional per-task `verify` seam to the scheduler, called after a worker returns and before the task is recorded complete; unit tests cover a green result, an incomplete result, and a missing verifier (today's behavior).
- [x] 1.2 Add a `maxTasks` cap that stops adding tasks once the dispatched count reaches it, lets the in-flight batch finish, and reports the remaining tasks; unit tests cover exact cap, partial batch, and no cap.
- [x] 1.3 Halt new dispatch after an executor error, a failed verification, or a merge block, while letting in-flight tasks finish and merge; unit tests cover serial and parallel runs.
- [x] 1.4 Keep both options optional so callers without them keep today's behavior; the existing scheduler suite passes unchanged.

## 2. Loop modes and result

- [x] 2.1 Add the `--serial` branch using the scheduler with concurrency 1 and isolation off; an integration test with a fake executor runs the graph to completion one task at a time.
- [x] 2.2 Add `--serial N`, rejecting 0, negative, and non-integer caps; tests assert exactly N dispatches, that a failed dispatch counts toward the cap, and that remaining tasks are reported.
- [x] 2.3 Reject `--serial` combined with `--parallel` before any worker starts; test asserts `MODE_CONFLICT` and zero dispatches.
- [x] 2.4 Keep the default `/hf-loop` path unchanged; test asserts one task start and `MODEL_STEP_REQUIRED`.
- [x] 2.5 Add the result fields (`mode`, `dispatched`, `completed`, `failed`, `remaining`, `stopReason`, `nextAction`) and test the serial, parallel, cap, incomplete, and completed outcomes.

## 3. Verification, approvals, and architecture docs

- [x] 3.1 Export a reader for a task's implementation evidence and use it in the verifier: a task is complete only when the graph says completed and the last attempt is green; unit tests cover green, failed, and missing evidence.
- [x] 3.2 Map preflight blockers to approval kinds and record a pending request with `hf_request_approval`, reusing an equivalent pending request and reporting its id; tests assert a request is created, not resolved, and that an existing request is not duplicated.
- [x] 3.3 Update the worker prompt to instruct `hf_complete_task`, to call `hf_request_approval` for a gated operation with its kind and resources, and to stop without resolving it; a test asserts all three instructions are present.
- [x] 3.4 Map a non-completed worker to `EXECUTOR_INCOMPLETE` and a pending or blocked approval to `APPROVAL_REQUIRED` with the request id; tests cover both.
- [x] 3.5 Probe whether the host session API exposes a permission/approval state; record the result as an evidence note and wire the signal if present, otherwise document the pending-request fallback.
- [x] 3.6 Rewrite the host/plugin contract in `docs/architecture.md` (host owns turns, permissions and approvals; the plugin drives host sessions) and add the serial/parallel execution diagram; `npm run docs:check` passes.
- [x] 3.7 Update `docs/safety.md` and the README to say the loop requests approvals, reports the pending id, and leaves resolution to the user; verify the wording matches the command output.

## 4. Parallel concurrency

- [x] 4.1 Add a test proving N disjoint-file tasks are active at the same time (barrier or overlapping timestamps), not merely scheduled together.
- [x] 4.2 Add a test proving overlapping-file tasks never run concurrently and the serialization is reported.
- [x] 4.3 Add an integration test where one parallel worker fails: in-flight workers finish, no new batch starts, and the failure and remaining tasks are reported.
- [x] 4.4 Update the parallel section of `docs/commands.md` with the worker count, collision rule, failure halt, and mutual exclusion; verify the examples match the parser.

## 5. Command parsing and prompt

- [x] 5.1 Parse `--serial`, `--serial N`, and `--serial=N`; tests cover the cap and the no-cap form.
- [x] 5.2 Parse `--parallel N` unchanged and reject the combination at the command boundary; tests assert the parser and the command agree.
- [x] 5.3 Detect `--auto` and unknown mode flags and report `MODE_UNKNOWN` with `--serial` as the replacement; a test asserts the message.
- [x] 5.4 Update the `/hf-loop` section of `docs/commands.md` and `src/assets/opencode/commands/hf-loop.md` with serial, the cap, parallel, mutual exclusion, minimal verification, and the approval stop; verify the prompt body names every flag.

## 6. End-to-end verification

- [x] 6.1 Add a fake-executor end-to-end matrix: serial to done, serial cap, parallel N, mode conflict, incomplete worker, failure halt, and a missing approval that records a pending request and stops; assert the mode, dispatched count, stop reason, remaining tasks, and that no approval is resolved.
- [x] 6.2 Run the real host probe for serial and parallel child sessions if the host API is available; attach the evidence note, or record the exact limitation if it is not.
- [x] 6.3 Run the repository's test, lint, typecheck, build, and docs checks and record the exact commands and exit statuses.

## Workflow follow-up

- Archive the change after review requirements are satisfied.
- Verify the archived capability and that it does not collide with the in-flight `agent-model-presets` change.
