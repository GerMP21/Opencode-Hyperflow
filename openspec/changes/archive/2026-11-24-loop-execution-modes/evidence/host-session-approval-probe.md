# Host session and approval probe

Probe date: 2026-11-24
Host package: `@opencode/plugin` 2.3.2 (installed under `node_modules/`)

## What was inspected

The plugin's `Plugin.define` setup context (`node_modules/@opencode/plugin/dist/promise/plugin.d.ts`) exposes:

| Domain | Methods | Relevance |
|---|---|---|
| `session` | `create`, `get`, `prompt`, `wait`, `switchAgent`, `switchModel`, `command`, `interrupt`, `move`, `context`, `instructions` | The loop already uses `create` + `prompt` + `wait` to drive one child session per task. |
| `permission` | `list({ sessionID })`, `get`, `reply`, `assert` | `list` returns the host's open `PermissionRequest`s for a session: `{ id, sessionID, action, resources, message? }`. |

`PermissionDomain` is `Pick<PermissionApi, "list" | "get" | "reply"> & { hook("evaluate"), assert }`
(`node_modules/@opencode/plugin/dist/promise/permission.d.ts`). `permission.list` takes
`{ sessionID: string }` and returns `PermissionRequest[]`
(`@opencode/client` generated types, `dist/promise/generated/types.d.ts`).

## Conclusion

The host does expose a permission/approval state for a session. It is the host's own
prompt system, separate from HyperFlow's durable approval records.

The signal is wired:

1. `CommandSessionDriver.pendingApprovals(sessionID)` is optional and implemented in
   `src/plugin/define.ts` with `context.permission.list({ sessionID })`.
2. After `wait`, the loop's child-session executor records any open prompt to
   `.hyperflow/verification/<TASK>-host-approvals.json` in the worker's directory.
3. The per-task verifier reads that marker when the task is not completed and returns
   an approval id, so the run reports `APPROVAL_REQUIRED` naming the host request
   instead of a bare `EXECUTOR_INCOMPLETE`.
4. The loop never replies to the host prompt and never resolves a HyperFlow approval.
   The user decides.

## Fallback when no host prompt exists

If the worker stopped without a host prompt, the durable `hf_request_approval`
record is the signal. The worker records it with the operation's kind and resources;
the verifier reports `APPROVAL_REQUIRED` with that request id. When neither exists,
the verdict is `EXECUTOR_INCOMPLETE`.

## Real-host limitation (task 6.2)

This environment has no running OpenCode host, so a real child session could not be
opened for a live serial or parallel probe. The probe above is a source/type
inspection of the installed host package. The dispatch, verification, cap, conflict,
halt and approval behaviour is covered by the fake-executor end-to-end matrix in
`tests/workflows/commands/loop.test.ts`; the host mapping is typechecked against
`@opencode/plugin` 2.3.2. A live probe remains a manual follow-up on a machine with a
host session.
