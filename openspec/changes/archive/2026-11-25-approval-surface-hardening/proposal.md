# Proposal

## Why

The approval system is currently write-only and self-grantable. `hf_request_approval` and `hf_resolve_approval` exist in `src/tools/approvals.ts` but are absent from the 42-entry registry, so a worker told to call `hf_request_approval` (the `/hf-loop` prompt does exactly that) cannot. The tool guard maps `hf_write_state` to `read`, and `hf_write_state` accepts `approvals.specsApproved`, `planApproved`, and `dependenciesApproved`, so the model can grant itself the approvals the workflow is supposed to reserve for the user. `hf_update_task` accepts `status: completed`, letting the model mark a task done without the lifecycle evidence `hf_complete_task` requires. The loop's "request, never grant" contract cannot be honoured when requests cannot be made and resolution has no supported path.

## What Changes

- Register `hf_request_approval` as a model-facing tool with declared arguments and a stable result carrying the pending record id.
- Provide a human-only resolution path: a CLI `approve`/`reject` command (and, when the host exposes it, a host permission assertion). Do not register `hf_resolve_approval` as a model tool.
- Remove the approval fields from `hf_write_state`; state writes can no longer grant specs, plan, or dependency approvals.
- Restrict `hf_update_task` to non-terminal statuses; `passed` and `completed` remain reachable only through `hf_complete_task`.
- Classify approval, state, and lifecycle tools as privileged in the tool guard instead of treating every HyperFlow tool as a read.
- Keep request reuse, pending-only records, audit events, and the "never resolve automatically" rule.
- Update the loop worker prompt, safety/commands/tools docs, and tests to match.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-contracts`: the approval request tool is registered; state-writing tools cannot grant approvals; task status cannot reach completion outside the lifecycle.
- `safety-approvals`: approval resolution is human-only; completion requires lifecycle evidence; privileged tools are not classified as reads.

## Impact

- `src/plugin/tool-registry.ts`, `src/tools/state.ts`, `src/tools/approvals.ts`, `src/tools/lifecycle.ts`
- `src/plugin/hooks.ts` (privileged-tool classification), `src/cli.ts` + `src/cli/commands/` (resolution path)
- `src/plugin/command-registry.ts` worker prompt, `src/assets/opencode/commands/hf-loop.md`
- `docs/tools.md`, `docs/safety.md`, `docs/commands.md`
- Tests: tool registry, approval tools, tool guard, CLI, loop
