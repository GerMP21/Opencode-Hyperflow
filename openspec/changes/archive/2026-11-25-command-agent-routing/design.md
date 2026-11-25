# Design

## Context

`CommandEntry` (`src/plugin/command-registry.ts:119-135`) has no agent field. `loadCommandPromptBodies` returns `{ name, description, agent, path, content, body }`, but `buildCommandRegistryWithPrompts` returns `{ ...entry, promptBody: prompt.body }` (`:484-494`), dropping `agent`. `define.ts` registers commands with only `name`, `description`, and `execute` (`:61-88`) and sends the body to `invocation.sessionID`. The host exposes `session.switchAgent` and `SessionCreateInput.agent` (`@opencode/plugin` 2.3.2), so both are available.

## Goals / Non-Goals

**Goals:**

- The owning agent is part of the command contract and is applied at runtime.
- A worker session runs as the implementation agent.
- Agent names are validated once, at load.
- Prompt bodies, docs, and code agree.

**Non-Goals:**

- Changing which agent owns which command, beyond correcting the four inconsistencies.
- Adding an agent at runtime; agents are still installed files.
- Switching agents before preflight; the command must be legal first.

## Decisions

### D1: `CommandEntry.agent` is required

Add `readonly agent: string` to `CommandEntry`; `buildCommandRegistryWithPrompts` sets it from the body and throws if the body has no agent. `describe` still builds the metadata; the prompt loader attaches the agent. A registry entry without a body or agent remains a packaging error.

### D2: Switch after preflight, before the body

In `runCommandEntry`, after the kernel preflight passes and before `entry.run`? The prompt body is delivered in `define.ts`, after `runCommandEntry`. The switch belongs in `define.ts`'s command execute: run preflight, then `context.session.switchAgent({ sessionID, agent: command.agent })`, then send the body. If the switch throws, report a command error and do not send the body. Keep the switch out of the preflight so a refusal changes nothing.

Alternative: switch inside `runCommandEntry` with the session id. Rejected: `runCommandEntry` is host-free and is called by tests without a session.

### D3: Worker sessions name the agent

Extend `CommandSessionDriver.open` input with `agent: string`. `define.ts` passes it to `context.session.create({ title, location, agent })`. The loop executor uses the implementation agent from the task's owning command (`build-engineer` for `hf-implement`); do not hardcode a string in two places — resolve it from the command registry.

### D4: Validate at load

`buildCommandRegistryWithPrompts` already loads the package; add a check that each agent name is in the installed agent set (the asset inventory). Fail load, not the first invocation.

### D5: Align the four prompt bodies

`hf-next`, `hf-verify`, `hf-bugfix`, and `hf-refactor` currently declare `hyper-conductor` while `docs/commands.md` says build-engineer/review-sentinel/spec-architect. Decide the owner from `docs/agents.md` (the more detailed table) and update the other two sources to match. Add an inventory test comparing prompt agents, docs table, and registry.

## Risks / Trade-offs

- **Switching the session changes model, temperature, and permissions mid-command** → that is the intent; preflight has already passed, and a failure to switch is reported rather than silently continuing.
- **A worker agent may lack a tool the task needs** → the build-engineer agent and the loop prompt must agree; tests cover the happy path.
- **The host may not support switching in an older 2.x** → the installed 2.3.2 types do; a switch failure is a blocker, not a fallback.
