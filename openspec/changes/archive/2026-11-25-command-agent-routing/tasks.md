# Tasks

## 1. Registry contract

- [x] 1.1 Add a required `agent` field to `CommandEntry`; attach it in `buildCommandRegistryWithPrompts` and fail when a body declares none.
- [x] 1.2 Validate every command's agent against the installed agent set at load; a missing agent fails registration with the command named.
- [x] 1.3 Add registry tests for the retained agent and the missing-agent refusal.

## 2. Runtime switching

- [x] 2.1 In the command execute path, switch the session to `command.agent` after preflight and before sending the prompt body; report a switch failure.
- [x] 2.2 Add `agent` to `CommandSessionDriver.open` and pass it to `context.session.create`; resolve the implementation agent from the registry instead of hardcoding it.
- [x] 2.3 Add tests: the command path calls `switchAgent` with the declared agent; the loop executor creates a worker with the implementation agent.

## 3. Alignment

- [x] 3.1 Reconcile the `agent` frontmatter for `hf-next`, `hf-verify`, `hf-bugfix`, and `hf-refactor` with `docs/agents.md` and `docs/commands.md`.
- [x] 3.2 Add an inventory test that the prompt agent, the docs table, and the registry agree for all 21 commands.
- [x] 3.3 Update `docs/plugins.md` and `docs/commands.md` execution steps to describe the switch.

## 4. Verification

- [x] 4.1 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run build`, and `npx vitest run`; record the exit statuses.
