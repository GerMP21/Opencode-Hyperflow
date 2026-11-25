# Proposal

## Why

Every command prompt body declares an `agent`, and `docs/agents.md` says the plugin registers each command with that binding and switches after preflight. The code parses the agent in `loadCommandPromptBodies`, then `buildCommandRegistryWithPrompts` returns only `{ ...entry, promptBody }`, discarding it. `define.ts` registers `{ name, description, execute }` and never calls `session.switchAgent`; worker sessions created by `/hf-loop` also omit the `agent` field even though `SessionCreateInput` accepts it. Commands therefore run as whatever agent the session already uses, and loop workers run as the host default. The declared bindings are decorative, and four prompt bodies disagree with `docs/commands.md` about which agent owns the command.

## What Changes

- Retain the command's owning agent in `CommandEntry` and attach it in `buildCommandRegistryWithPrompts`.
- After preflight passes and before the prompt body is sent, switch the session to the owning agent with `context.session.switchAgent`; refuse if the switch fails.
- Pass `agent` to `context.session.create` for scheduled worker sessions (build-engineer for implementation workers), and keep the working-directory binding.
- Validate at load that every command's owning agent exists; a missing agent is a registration error.
- Align the prompt-body `agent` frontmatter with `docs/agents.md` and `docs/commands.md` for `hf-next`, `hf-verify`, `hf-bugfix`, and `hf-refactor`.
- Add tests: registry retains the agent; the command path switches; workers are created with an agent; a missing agent refuses.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-host`: commands are registered with and switched to their owning agent; worker sessions name their agent.

## Impact

- `src/plugin/command-registry.ts`, `src/plugin/define.ts`
- `src/assets/opencode/commands/*.md` (four bindings), `docs/agents.md`, `docs/commands.md`
- Tests: command registry, plugin host contract, loop executor
