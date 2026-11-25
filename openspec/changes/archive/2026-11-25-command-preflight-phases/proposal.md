# Proposal

## Why

`preflightCommand` substitutes `state.phase` when a command has no target phase, then asks the kernel for a transition to that same phase. The kernel treats `IMPLEMENTING` as a task-bound target and adds `TASK_REQUIRED` when no task id is supplied, so every non-advancing command is refused during implementation. A runtime probe on a project in `IMPLEMENTING` returns `TASK_REQUIRED` for `/hf-status`, `/hf-next`, `/hf-review`, and `/hf-fuzz`; `/hf-bugfix` and `/hf-refactor` fail the same way exactly when their workflow is active. `/hf-status` should never require a task. Separately, the declared `requiresPhase` set is never read at runtime, so command phase metadata disagrees with the kernel (for example `/hf-verify` advertises `IMPLEMENTING`, but the kernel refuses `VERIFIED` from there).

## What Changes

- Split preflight into two modes: an **advancing** command (non-null target phase) asks the kernel for a transition; an **inspecting** command (null target phase) checks only state existence and its declared phase set, and never supplies an `IMPLEMENTING` target.
- Require a task id only for commands that advance to `IMPLEMENTING`.
- Enforce `requiresPhase` in preflight, or remove it from the registry and docs; a command invoked outside its declared phases is refused with the allowed set.
- Align `/hf-verify`'s declared phases with the kernel's `PHASE_ENTRY` for `VERIFIED`.
- Add a command-by-phase test matrix covering `IMPLEMENTING` for status, next, review, fuzz, ablate, bugfix, and refactor.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `command-surface`: read-only commands are legal in their declared phases without a task; task ids are required only for advancing commands; declared phase sets are enforced.

## Impact

- `src/plugin/command-registry.ts` (`preflightCommand`, `needsTask`, command metadata)
- `src/core/workflow/index.ts` (only if a task id rule needs to distinguish advancing from inspecting)
- `src/assets/opencode/commands/hf-verify.md` / registry phase sets
- `tests/plugin/command-registry.test.ts`, a new preflight matrix test
- `docs/commands.md` and `docs/agents.md` phase claims
