> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
## Task 9 findings - 2026-05-17

- Existing canonical state is `src/core/schemas/index.ts` `StateSchema`; the kernel should validate through that schema and never maintain a parallel state shape.
- Existing phase transition rules live in `src/core/schemas/transitions.ts`; illegal transition rejection should delegate there so PRD examples like `STACK_UNKNOWN -> PLAN_DRAFTED` remain centralized.
- `ArtifactRepository` already owns atomic `state.json` writes and append-only `audit.log`; the workflow kernel now composes that repository instead of writing files directly.
- Permission checks need to evaluate the effective command phase for phase-entering commands such as `hf-implement`; otherwise legal implementation entry is misclassified as a pre-implementation app-code edit.
- Telemetry is implemented as a local-only stub that returns audit events for repository append. No network/export path was added.
