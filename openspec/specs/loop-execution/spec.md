# loop-execution Specification

## Purpose

Defines how the implementation loop selects and executes tasks: serial or
concurrent worker sessions, per-task verification before advancing, the
boundaries that stop a run, and the reporting the user relies on.

## Requirements

### Requirement: Default loop remains a single-task starter

`/hf-loop` without a mode flag SHALL start at most one task and return control to
the model. It MUST NOT continue to a second task in the same invocation.

#### Scenario: Default starts one task

- **WHEN** `/hf-loop` runs in an implementation phase with ready tasks
- **THEN** it starts one task and stops with a checkpoint that tells the model to finish it

#### Scenario: Default does not run the graph

- **WHEN** several tasks are ready and `/hf-loop` runs without a mode flag
- **THEN** exactly one task is started and the remaining ready tasks are reported as unstarted

### Requirement: Serial autonomous mode

`/hf-loop --serial` SHALL select ready tasks one at a time, run each through one
host worker session, and repeat until no ready task remains or a boundary stops
the run. Only one worker MUST be active at a time.

#### Scenario: Serial runs to completion

- **WHEN** `/hf-loop --serial` runs with a task graph whose tasks all complete
- **THEN** it dispatches the tasks in dependency order, one at a time, and stops when no ready task remains

#### Scenario: Serial never overlaps workers

- **WHEN** two ready tasks have disjoint files
- **THEN** serial mode runs the second only after the first worker has finished

### Requirement: Serial task cap

`/hf-loop --serial N` SHALL stop after N tasks have been dispatched, even when
more tasks are ready, and MUST report the tasks it left. Without N, serial mode
runs until the graph is done. N MUST be a positive integer.

#### Scenario: Cap stops the run

- **WHEN** `/hf-loop --serial 3` runs with ten ready tasks
- **THEN** three tasks are dispatched, the run stops, and the remaining tasks are reported

#### Scenario: No cap runs until done

- **WHEN** `/hf-loop --serial` runs with no number
- **THEN** it continues until no ready task remains or a boundary stops it

#### Scenario: Invalid cap is rejected

- **WHEN** `/hf-loop --serial 0` or a non-integer cap is requested
- **THEN** the command rejects the request before dispatching any task

### Requirement: Concurrent mode

`/hf-loop --parallel N` SHALL run up to N non-colliding tasks concurrently, each
in an isolated working copy, and merge results in a recorded order. It MUST
continue in batches until no ready task remains or a boundary stops the run. N
MUST be between 1 and 16.

#### Scenario: Disjoint tasks overlap

- **WHEN** four ready tasks have disjoint expected files and concurrency is 4
- **THEN** the four workers are active at the same time

#### Scenario: Colliding tasks serialize

- **WHEN** two ready tasks declare overlapping expected files
- **THEN** they never run concurrently and the serialization is reported

#### Scenario: Invalid concurrency is rejected

- **WHEN** concurrency is outside 1–16
- **THEN** the command rejects the request instead of running unbounded

### Requirement: Modes are mutually exclusive

A run that combines `--serial` with `--parallel` MUST be rejected before any
worker starts, and the refusal MUST name both flags.

#### Scenario: Combined modes are refused

- **WHEN** `/hf-loop --serial --parallel 4` is requested
- **THEN** no task is dispatched and the run reports that the modes cannot be combined

### Requirement: Per-task verification before advancing

A task SHALL count as complete only when the task graph records it completed and
its implementation evidence records a passing test. A worker that returns
without that state MUST be reported as incomplete and MUST NOT be recorded as
complete.

#### Scenario: Completed and green advances

- **WHEN** a worker returns and the task is completed with green evidence
- **THEN** the run advances to the next task

#### Scenario: Worker returns incomplete

- **WHEN** a worker returns but the task is still pending or the evidence is missing
- **THEN** the task is reported incomplete and the run stops dispatching new tasks

#### Scenario: Evidence is not green

- **WHEN** the task is marked completed but its recorded test failed
- **THEN** the run reports the inconsistency and does not treat the task as verified

### Requirement: Failure stops new dispatch

After a failed or incomplete worker, the loop MUST NOT dispatch a new task.
Tasks already in flight SHALL finish and merge, and the run MUST report the
failure, the affected task, and the remaining tasks.

#### Scenario: Serial stops at the failure

- **WHEN** a serial worker fails verification
- **THEN** no further task is dispatched and the failure is reported

#### Scenario: Parallel drains in-flight work

- **WHEN** a parallel worker fails while other workers are active
- **THEN** the active workers finish and merge, no new batch starts, and the failure is reported

### Requirement: Approvals are requested, never granted automatically

When a run stops for a missing approval, the loop SHALL record a pending
approval request with the correct kind and covered resources and MUST report its
identifier. It MUST NOT resolve, grant, or infer an approval. If an equivalent
pending request exists, it MUST reuse it instead of creating a duplicate.

#### Scenario: Missing approval is requested

- **WHEN** a run reaches an operation that needs an approval with no existing grant
- **THEN** a pending approval request is recorded with the kind and resources, its identifier is reported, and the run stops

#### Scenario: Existing request is reused

- **WHEN** an equivalent pending request already exists
- **THEN** the run reports that request instead of creating a second one

#### Scenario: Approval is never granted by the loop

- **WHEN** the loop has requested an approval
- **THEN** the request stays pending and only the user can resolve it

### Requirement: Workers request the approval they need

A worker that reaches a gated operation SHALL request the approval it needs with
the operation's kind and covered resources, then stop without performing the
operation and without resolving the approval. A worker MUST NOT invent a kind
for an operation that has no matching approval kind.

#### Scenario: Worker requests a dependency approval

- **WHEN** a worker needs to install a dependency
- **THEN** it records a pending dependency approval naming the package and returns without installing it

#### Scenario: Worker does not self-approve

- **WHEN** a worker has requested an approval
- **THEN** it does not call the resolution path and leaves the decision to the user

#### Scenario: No matching kind

- **WHEN** an operation needs permission but no approval kind covers it
- **THEN** the worker stops and reports the operation instead of inventing a request

### Requirement: Minimal verification only

The loop SHALL NOT run project verification or review after the tasks finish. It
MUST stop at the implementation boundary and report the next command for the
user to run.

#### Scenario: Stops at implemented

- **WHEN** every task completes under `--serial` or `--parallel`
- **THEN** the workflow is left at the implementation boundary and the next action is project verification

#### Scenario: No automatic review

- **WHEN** the loop finishes its tasks
- **THEN** no review command runs and the review remains a user action

### Requirement: Run reporting

The loop SHALL report the mode it used, each dispatched task with its outcome,
the stop reason, the tasks left ready or pending, and the next legal action. A
run MUST NOT end silently.

#### Scenario: Every stop is explained

- **WHEN** a run stops for any reason
- **THEN** it reports the mode, the stop reason, the task outcomes, and the next action

#### Scenario: Remaining work is visible

- **WHEN** a run stops before the graph is done
- **THEN** the ready and pending tasks it did not dispatch are listed

### Requirement: Host owns turns and permissions

Worker execution SHALL use host-owned sessions. The plugin MUST NOT spawn its own
model process or shell out to a second model; the host owns model turns,
permissions, and approvals.

#### Scenario: Worker is a host session

- **WHEN** a task is dispatched
- **THEN** it runs in a host session bound to the task's working directory

#### Scenario: No private model process

- **WHEN** the loop needs a model to implement a task
- **THEN** it uses the host session API rather than starting a separate model process
