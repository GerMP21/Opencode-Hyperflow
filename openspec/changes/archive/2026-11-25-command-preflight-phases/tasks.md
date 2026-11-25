# Tasks

## 1. Preflight split

- [x] 1.1 Add an explicit advancing/inspecting branch to `preflightCommand`; stop substituting `state.phase` for null-target commands.
- [x] 1.2 Pass a task id only when the target phase is `IMPLEMENTING`; keep `TASK_REQUIRED` for advancing commands without one.
- [x] 1.3 Enforce `entry.requiresPhase` in both branches with a `PHASE_NOT_ALLOWED` blocker that names the accepted phases.
- [x] 1.4 Update `needsTask` or remove it if the new branch makes it redundant.

## 2. Metadata alignment

- [x] 2.1 Audit every registry entry's `requiresPhase` against the kernel's `PHASE_ENTRY`; correct `/hf-verify` and any other mismatch.
- [x] 2.2 Verify `/hf-bugfix` and `/hf-refactor` reach their modules from `IMPLEMENTING`.
- [x] 2.3 Update `docs/commands.md` and `docs/agents.md` phase claims to match.

## 3. Tests and verification

- [x] 3.1 Add a table-driven command-by-phase test: inspecting commands pass in `IMPLEMENTING`, advancing commands without a task are refused, and a command outside its phase set names the accepted phases.
- [x] 3.2 Keep the existing byte-identical refusal test and the repeated-blocker test passing.
- [x] 3.3 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run build`, and `npx vitest run`; record the exit statuses.
