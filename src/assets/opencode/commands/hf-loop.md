---
description: Implement ready tasks continuously until complete, blocked, or interrupted
agent: hyper-conductor
version: 1.0.0
status: released
---

Run the HyperFlow implementation loop across ready tasks with strict stopping conditions.

Modes:
- No flag: start **one** task and stop so the model can finish it. This is the default cadence; do not continue to a second task.
- `--serial`: run ready tasks one at a time, in dependency order, until the graph is done or a boundary stops the run.
- `--serial N`: the same, but stop after N tasks have been dispatched. N is a positive integer and counts a failed dispatch too. Without N there is no cap.
- `--parallel N`: run up to N non-colliding tasks concurrently (1–16). Each concurrent task runs in its own isolated copy and results merge back in a recorded order.
- `--serial` and `--parallel` are mutually exclusive. If the user gives both, report `MODE_CONFLICT` and dispatch nothing.
- `--auto` and other retired mode flags are not accepted. Report `MODE_UNKNOWN` and suggest `--serial`.

Steps:
1. Use `hf_read_state` to confirm tasks and test strategy exist. If not, recommend `/hf-tasks` or `/hf-testmap` and stop.
2. Run the command with the requested mode. The command performs preflight in code before any worker starts; do not attempt to work around a refusal.
3. For every worker (serial or concurrent), the loop verifies the result before advancing: the task graph must record the task completed **and** its last recorded attempt must be green. A worker that returns without both is incomplete and stops new dispatch.
4. Stop immediately when a task is blocked, the repair cap is reached, the dispatch cap is reached, a required approval is pending, or verification fails. Do not skip the failing task to keep going.
5. Do **not** run `/hf-verify` or `/hf-review` from the loop. Stop at the implementation boundary and report `/hf-verify` as the next action.

Expected output:
- The mode used and the number of tasks dispatched.
- Tasks completed in this run with test evidence, and the tasks left ready or pending.
- The reason the loop stopped, plus the next legal action.
- For a stop caused by a missing approval: the pending approval's identifier and the resources it covers.

Approvals:
- An operation that needs an approval (install a dependency, run a migration, delete files, change security-critical code) is never performed by the loop. A worker calls `hf_request_approval` with the matching kind and the exact resources, then stops.
- If the preflight is blocked by a missing `specs`, `plan`, or `dependency` approval, the loop records a pending request (reusing an equivalent one) and reports its id.
- Never resolve, grant, or infer an approval. The user resolves a request with `npx opencode-hyperflow approvals approve <id>` (or `reject`).

Parallel mode:
- `--parallel N` accepts N between 1 and 16. Each concurrent task runs in its own isolated copy, driven by a child session, and results merge back in a recorded order.
- Two tasks whose declared files overlap never run concurrently, and the run reports the serialization.
- A failure stops new batches; workers already in flight finish and merge.
- Do not claim a parallel run happened if the command reported `EXECUTOR_REQUIRED`, `CONCURRENCY_INVALID`, or a serialised run; report the blocker or warning verbatim.

Safety constraints:
- Do not run indefinitely; honor the dispatch cap, repair caps, and user interruption.
- Do not skip TDD for implementation tasks.
- Do not continue past failing verification, a failed worker, or an unresolved approval.
