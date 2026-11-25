# Design

## Context

`hf_request_approval`, `hf_resolve_approval`, and `hf_has_approval` live in `src/tools/approvals.ts`; the first two are not in `src/plugin/tool-registry.ts` and `src/tools/index.ts` does not export the module. `hf_write_state` accepts approval booleans (`src/tools/state.ts:95-113`), and the guard maps every HyperFlow tool without a command to `read` (`src/plugin/hooks.ts:189-192`). `hf_update_task` writes terminal statuses directly (`src/plugin/tool-registry.ts:103`). The loop prompt instructs workers to call `hf_request_approval` and not `hf_resolve_approval`, but only the first half is implementable.

## Goals / Non-Goals

**Goals:**

- A worker can request an approval through the host tool surface.
- A human can approve or reject it with a durable record and audit event.
- The model cannot grant, resolve, or bypass an approval.
- A task cannot be completed without the lifecycle evidence.

**Non-Goals:**

- Changing the ten approval kinds or their resource scoping.
- Auto-approving an operation or inferring a grant.
- Adding a new workflow phase or command.

## Decisions

### D1: Register request, not resolution

Register `hf_request_approval` with a strict schema (`kind`, `resources`, `reason?`) and return `{ ok, approval: { id, kind, status, requestedAt }, resources, message }`. Keep `hf_resolve_approval` out of the registry. The human path is a CLI command `opencode-hyperflow approvals approve|reject <id> [--resource ...]`, and, when the host exposes `context.permission.assert`, a guarded host assertion may resolve. This preserves the request/stop contract and gives the user a real path.

Alternative: register `hf_resolve_approval` and rely on the guard. Rejected: the model would still be able to call it in a phase where the guard's target does not match, and the approval would be self-granted.

### D2: `hf_write_state` loses approval fields

Remove `approvals` from the tool schema and from `HfWriteStateOptions`. A caller that sends it gets a schema-strict rejection (see D4). Keep `currentTaskId`, `activePlanId`, and `stackStatus`.

### D3: `hf_update_task` loses terminal statuses

Accept `pending`, `in_progress`, `blocked`, `failed`. Remove `passed`, `completed`, and `skipped`; skipping is a planning decision, not a status edit. `hf_complete_task` remains the only completion path and keeps its evidence and kernel checks.

### D4: Reject undeclared arguments at the boundary

Use strict zod objects for the tools this change touches (`hf_write_state`, `hf_update_task`, `hf_request_approval`) so an undeclared `approvals` or `phase` payload is rejected rather than stripped. The docs promise rejection; make it true at the host boundary.

### D5: Privileged-tool classification

Replace the `isHyperflowTool -> read` shortcut with a table: read tools (`hf_read_state`, `hf_next_task`, ...) stay `read`; state/lifecycle/approval mutators resolve to `edit-hyperflow` or a dedicated `approval` operation. `hf_request_approval` is allowed (it creates a pending record); any tool that would resolve or set approval flags is refused. The guard keeps the refactor-drift completion check.

### D6: CLI resolution writes both halves

The approve/reject command writes the state record and the scoped resources atomically, appends `approval.granted` or `approval.rejected`, and prints the id, kind, and resources. It never runs a command or tool on the user's behalf.

## Risks / Trade-offs

- **Breaking `hf_write_state` callers** → only in-tree callers use approvals today; the docs and tests are updated, and the refusal names the replacement.
- **A CLI path is less discoverable than a slash command** → document it in `docs/safety.md` and `/hf-status` output; a future `/hf-approve` command can wrap it without changing the spec.
- **The host may not expose `permission.assert`** → the CLI path is the baseline; the host assertion is an optional upgrade.
- **A model can still call `hf_complete_task` early** → the tool already refuses without evidence; the guard and the verifier remain the backstop.
