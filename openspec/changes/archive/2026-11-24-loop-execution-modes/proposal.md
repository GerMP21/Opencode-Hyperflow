# Proposal

## Why

`/hf-loop` is the only command meant to advance more than one task, but its
default path starts a single task and hands control back to the model. The
concurrent path (`--parallel N`) already batches workers, yet it marks a task
complete as soon as the worker returns, without checking that the task actually
finished green. There is no serial autonomous mode, and `docs/architecture.md`
says HyperFlow never schedules model turns even though the parallel path already
drives host-owned sessions. This change makes task iteration explicit,
trustworthy, and documented: `--serial` iterates one task at a time; `--parallel
N` runs non-colliding tasks concurrently; every worker is verified before the
run advances.

## What Changes

- Add `/hf-loop --serial`: run ready tasks one at a time, through one host worker
  session per task, until the graph is done or a boundary stops the run.
- Add `/hf-loop --serial N`: stop after N tasks have been dispatched. Without N
  there is no cap.
- Keep `/hf-loop --parallel N` (1–16): up to N non-colliding tasks run
  concurrently in isolated copies and merge back in a recorded order. It already
  batches; this change adds the same per-worker verification and an explicit
  failure rule.
- **Reject `--serial` combined with `--parallel`** before any worker starts, with
  a message naming both flags.
- Add per-task verification to both modes: a task counts as complete only when
  `tasks.json` records it completed and its implementation evidence is green.
  A worker that returns without finishing stops further dispatch and is reported
  as incomplete, never as complete.
- When an operation needs an approval, the loop records a pending approval
  request with the correct kind and resources, reports its identifier, and stops.
  Workers request the operation-level approval they need. The loop never
  resolves, grants, or infers an approval.
- Failure semantics: after a failed or incomplete worker, no new task is
  dispatched; tasks already in flight finish and merge; the run reports the
  failure and the remaining tasks.
- Minimal verification only. `--serial` and `--parallel` do **not** run
  `/hf-verify` or `/hf-review`; the user runs those manually after the loop
  stops at `IMPLEMENTED`.
- Keep the default `/hf-loop` behavior unchanged: start one task and hand back to
  the model.
- Rewrite the architecture and command documentation: the host owns model turns,
  sessions, permissions, and approvals; the plugin drives host sessions and owns
  selection, scheduling, verification, and state.

Non-goals:

- Automatic quality-gate verification or review per task.
- Auto-approving or auto-resolving dependency installs, migrations, deletions,
  or any other approval-gated operation.
- Changing the scheduler's dependency/file-conflict rules or the parallel merge
  algorithm.
- A new command; the surface stays at 21 `/hf-*` commands.

## Capabilities

### New Capabilities

- `loop-execution`: owns how `/hf-loop` selects tasks, chooses serial or
  concurrent execution, drives host worker sessions, verifies each worker's
  outcome before advancing, and reports the boundary that stopped the run.

### Modified Capabilities

- None. `openspec/specs/` is empty; this change defines the behavior under the
  new capability rather than editing another change's delta.

## Impact

- `src/workflows/commands/loop.ts`: serial branch, task cap, mode validation,
  minimal-result contract.
- `src/plugin/command-registry.ts`: parse `--serial`, `--serial N`, and
  `--parallel N`; pass the session driver; reject the combination.
- `src/core/scheduler.ts`: a verification seam after each worker and a task cap;
  stop dispatching after a failure; no blind `completed`.
- `src/assets/opencode/commands/hf-loop.md`: command prompt body.
- `docs/architecture.md`, `docs/commands.md`, `README.md`: the new execution
  contract and the corrected host/plugin responsibility split.
- Tests: serial until done, serial cap, parallel concurrency, rejected
  combination, incomplete worker, approval stop, failure stops dispatch.
