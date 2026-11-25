# Tasks

## 1. Tool surface

- [x] 1.1 Register `hf_request_approval` in `src/plugin/tool-registry.ts` with strict `kind`/`resources`/`reason` arguments and a result carrying the pending id; add it to the contract test.
- [x] 1.2 Remove the `approvals` field from `hf_write_state` (tool schema and `src/tools/state.ts`); make the affected schemas strict.
- [x] 1.3 Remove `passed`, `completed`, and `skipped` from `hf_update_task`; return a refusal that names `hf_complete_task`.
- [x] 1.4 Add tests: request creates one pending record; unknown kind writes nothing; `hf_write_state` with approvals is rejected; `hf_update_task` cannot complete.

## 2. Human resolution path

- [x] 2.1 Add `opencode-hyperflow approvals approve|reject <id>` (or an equivalent subcommand) that writes the record and the scoped resources atomically and appends the audit event.
- [x] 2.2 Make an unknown id, an already-resolved id, and an unknown decision refusals that write nothing.
- [x] 2.3 Add tests for approve, reject, idempotent refusal, and the audit event.

## 3. Guard and lifecycle

- [x] 3.1 Classify approval, state-writing, task-status, and lifecycle tools as privileged in `src/plugin/hooks.ts`; allow `hf_request_approval`, refuse anything that grants or resolves.
- [x] 3.2 Keep the refactor-drift completion check and add a test that a self-grant attempt is refused.
- [x] 3.3 Add a test that `hf_complete_task` still completes a green, evidenced task through the kernel.

## 4. Loop, docs, and verification

- [x] 4.1 Update the `/hf-loop` worker prompt and `hf-loop.md` to say request-and-stop, and to name the human resolution command.
- [x] 4.2 Update `docs/tools.md`, `docs/safety.md`, and `docs/commands.md` to describe the request tool and the human-only resolution.
- [x] 4.3 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run build`, and `npx vitest run`; record the exit statuses.
