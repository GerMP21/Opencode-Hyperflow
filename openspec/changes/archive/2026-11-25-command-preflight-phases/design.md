# Design

## Context

`preflightCommand` (`src/plugin/command-registry.ts:576-600`) computes `targetPhase = entry.targetPhase ?? state.phase` and `taskId = needsTask(entry) ? ... : null`, then calls the kernel with that target. `needsTask` is `entry.targetPhase === "IMPLEMENTING"`, so a null-target command inherits `IMPLEMENTING` but no task id, and the kernel's `blockersFor` adds `TASK_REQUIRED` (`src/core/workflow/index.ts:183-188`). `requiresPhase` is stored but never read. `PHASE_ENTRY.VERIFIED` accepts `IMPLEMENTED`, `VERIFYING`, `VERIFIED` (`src/core/workflow/index.ts:42`), while the registry advertises `IMPLEMENTING` for `/hf-verify`.

## Goals / Non-Goals

**Goals:**

- Read-only and inspecting commands work in every phase they declare, including `IMPLEMENTING`.
- Advancing commands still require a task id.
- Declared phase metadata is enforced or removed, not decorative.
- Registry metadata agrees with the kernel's entry rules.

**Non-Goals:**

- Changing the kernel's transition table or making any illegal transition legal.
- Adding a new command.
- Changing task selection semantics.

## Decisions

### D1: Two preflight modes instead of one inferred target

An entry with `targetPhase !== null` is **advancing**: call `checkPhaseTransition` with that target and a task id when the target is `IMPLEMENTING`. An entry with `targetPhase === null` is **inspecting**: require state, check `entry.requiresPhase` against `state.phase`, and return a read-only `WorkflowCheckResult` with no target phase. This removes the manufactured `state.phase` target entirely.

Alternative: keep the single path and special-case `TASK_REQUIRED`. Rejected: it leaves the meaningless self-transition and hides the real distinction.

### D2: Enforce `requiresPhase`

Check `entry.requiresPhase.includes(state.phase)` in the inspecting and advancing paths, with `EMPTY` handled by the state-missing refusal. A mismatch returns a `PHASE_NOT_ALLOWED` blocker naming the current phase and the accepted set. This makes the metadata honest and catches the `/hf-verify` mismatch.

Alternative: delete `requiresPhase`. Rejected: the docs and the command table depend on it; enforcing is cheaper than removing a useful contract.

### D3: Correct the metadata

Set `/hf-verify`'s `requiresPhase` to `IMPLEMENTED`, `VERIFYING`, `VERIFIED` unless the kernel's entry set is deliberately changed. Audit the rest of the table for the same class of mismatch.

### D4: Tests as a matrix

Add a table-driven test that runs every registered command in `IMPLEMENTING` (and a few other phases) and asserts the expected outcome: inspecting commands pass, advancing commands without a task are refused, and a command outside its declared set names the accepted phases. This is the regression guard for the whole class.

## Risks / Trade-offs

- **Enforcing `requiresPhase` may expose commands that relied on the kernel alone** → the matrix test will list them; correcting metadata is part of the change.
- **Inspecting commands no longer get kernel precondition checks** → they were not advancing, and the kernel's `blockersFor` is target-specific; the command module still performs its own checks.
- **`/hf-status` in `EMPTY`** → still refused with `STATE_MISSING`; the CLI status remains the bootstrap view.
