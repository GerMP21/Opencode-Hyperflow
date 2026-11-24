# Design

## Context

See `proposal.md` for motivation and `specs/loop-execution/spec.md` for the
contract. The current shape:

- `/hf-loop` has two branches. Without `--parallel` it validates the phase,
  selects one task, runs preflight, calls `hf_begin_task`, and stops with
  `MODEL_STEP_REQUIRED`. With `--parallel N` it delegates to
  `runParallelScheduler`, which selects batches of disjoint-file tasks, runs
  them through child sessions in isolated copies, merges by task id, and repeats
  until the graph is done.
- The scheduler marks a task `completed` as soon as the executor returns. It does
  not read `tasks.json` or the implementation evidence afterwards.
- The host session driver is narrow: `open({ directory, title, prompt })` and
  `wait(sessionID)`. The plugin already supplies it to `--parallel`.
- The scheduler derives concurrency safety from `dependencies` and
  `filesLikelyTouched`; `parallelizable` is ignored.
- `docs/architecture.md` says HyperFlow "never schedules model turns", which the
  parallel path already contradicts: the host supplies the session API and the
  plugin drives host-owned sessions.

## Goals / Non-Goals

**Goals:**

- One execution engine for serial and concurrent runs, with the same ordering,
  verification, and stop reporting.
- `--serial` and `--serial N` as the explicit autonomous serial mode; no cap
  without N.
- `--parallel N` keeps its current batching and adds real completion checks.
- A worker that returns without finishing is never reported as complete.
- The architecture documentation states the host/plugin split honestly.

**Non-Goals:**

- Automatic `/hf-verify` or `/hf-review`.
- Auto-approving any gated operation.
- Changing dependency/file-lock rules, isolation, or merge ordering.
- Adding a 22nd command.

## Decisions

### D1: `--serial` is the scheduler with concurrency 1 and no isolation

`--serial` calls `runParallelScheduler` with `concurrency: 1` and
`isolate: false`. The scheduler already selects ready tasks in dependency order,
runs them one at a time when concurrency is 1, and repeats until done.

- Alternative: a separate serial loop over `hf_next_task`. Rejected — it would
  duplicate selection, ordering, and verification, and `hf_next_task`'s order is
  not the scheduler's.
- Alternative: keep the current one-task-per-invocation behavior and let the model
  re-invoke. Rejected — that is the default path, not autonomy.

With concurrency 1 and isolation off, the working directory is the project
itself. There is no copy and no merge, which is correct for a serial run.

### D2: `--serial N` caps dispatches at the scheduler

Add `maxTasks?: number` to the scheduler options. The scheduler stops adding
tasks to a batch once the number of dispatched tasks reaches the cap; the batch
in flight finishes, then the run stops and reports the remaining tasks.

- The cap counts dispatched tasks, including a task that later fails, because the
  user asked for a bounded number of attempts, not a bounded number of successes.
- A cap of 0, a negative number, or a non-integer is rejected before dispatch.
- Without N there is no cap; the run stops when the graph is done or a boundary
  stops it.

### D3: Verification is a scheduler seam, not an executor detail

Add `verify?: SchedulerTaskVerifier` to the scheduler, called after the executor
returns and before the task is recorded complete. It receives the task and the
same context the executor received, so it can inspect the working directory.

```
executor finishes
      |
      v
verify(task, context)  -> { ok, reason }
      |
      +-- ok        -> merge / mark completed
      +-- not ok    -> mark blocked, keep the copy, halt scheduling
```

- Alternative: the executor wraps `wait` and throws on incomplete. Works, but
  hides policy in the session driver and makes the scheduler's completion rule
  depend on the caller. The seam keeps the scheduler honest for every caller.
- The command supplies a verifier that reads `tasks.json` and the task's
  implementation evidence. It is the only place that decides what "complete"
  means.

### D4: A failure stops new dispatch, not in-flight work

The scheduler sets a halt flag when an executor throws, verification fails, or a
merge blocks. After the current batch merges, it stops selecting new tasks.
Tasks already running finish and merge so their work is not lost; their results
are reported.

- Alternative: cancel in-flight workers. Rejected — the host has no cancellation
  contract here, and discarding partial work is worse than draining it.

### D5: Mode validation lives in the loop command

The registry parses `--serial`, `--serial N`, and `--parallel N` and passes them
through. `runLoopCommand` rejects `--serial` with `--parallel` before any
dispatch, returning a `MODE_CONFLICT` blocker. Keeping validation in the command
means the same rule holds for any caller, not just the parser.

### D6: Approval handling is request-and-stop

HyperFlow already has a durable approval system: `hf_request_approval` records a
pending request with a kind and resources, `hf_resolve_approval` resolves it, and
`hf_has_approval` checks a grant. The loop uses the request half only.

- The parent maps a preflight blocker to an approval kind (`specs`, `plan`,
  `dependency`, `migration`, `delete-files`, `commit`, and so on) and records a
  pending request when one does not already exist. It reports the approval id and
  the covered resources, then stops.
- The worker prompt instructs the model to request the operation-level approval
  itself and stop: a dependency install names the package, a migration names the
  migration, a deletion names the paths. It never resolves the request.
- An equivalent pending request is reused, not duplicated. An operation with no
  matching kind is reported as a blocker; the loop does not invent a request.
- The host's own `ask` prompt is separate: it may still fire for a tool call, and
  the durable approval is the HyperFlow record the user can inspect. If the host
  exposes a permission state, the verifier maps it to `APPROVAL_REQUIRED` with the
  pending request id; otherwise the incomplete-task report is the fallback.

No path grants, resolves, or infers an approval.

### D7: Minimal verification only

The loop stops at the implementation boundary. It does not run project
verification, review, or quality gates. The result's `nextAction` points at
`/hf-verify` when the graph is done.

### D8: Default behavior is unchanged

`/hf-loop` without `--serial` or `--parallel` keeps the one-task starter
contract. Autonomy is opt-in, so a user who wants the model-in-the-loop cadence
does not get a long-running command by accident.

### D9: Documentation is part of the change

The architecture sentence about never scheduling model turns is replaced with the
host-owned-session contract. `docs/commands.md`, the README loop row, and the
`hf-loop` command prompt body get the modes, the cap, the mutual exclusion, and
the "no automatic verify/review" rule.

## Risks / Trade-offs

- **Worker completion is only as good as the evidence** → the verifier requires a
  completed task and a green attempt; missing evidence is incomplete, never a
  pass. Tests cover a worker that returns early.
- **A worker waiting on approval can look like a hang** → the worker requests the
  approval durably and stops; the verifier reports the pending request id instead
  of a bare incomplete. A host permission signal, if it exists, upgrades the
  report to `APPROVAL_REQUIRED`. A timeout is a follow-up if the host exposes no
  signal.
- **Approval requests can pile up** → the loop reuses an equivalent pending
  request and reports its id instead of creating duplicates.
- **Serial partial edits stay in the project tree** → no rollback is attempted;
  the run stops and reports the task. The user decides whether to fix or re-plan.
- **Halt-on-failure changes parallel behavior** → existing tests that expected
  independent batches to continue after a failure need updating; the new rule is
  explicit and tested.
- **Serial runs can be long** → no cap without N is the requested behavior; the
  cap exists for bounded runs, and the run reports progress per task.
- **The cap counts failures** → a failed dispatch consumes budget; this is
  documented and tested.

## Migration Plan

- Additive flags; the default path is unchanged. No state or file migration.
- `--auto` was never released; if a stale invocation is seen, report
  `MODE_UNKNOWN` with `--serial` as the replacement rather than silently
  accepting it.
- Rollback is removing the flags; the scheduler's verify/maxTasks options are
  optional and default to today's behavior for other callers.

## Open Questions

- Does the host expose a permission/approval state for a session? The durable
  request is already settled; the host signal only decides whether the report is
  `APPROVAL_REQUIRED` with an inline prompt or the pending-request fallback. This
  does not change the approach or the task breakdown.
