> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
Kept production code unchanged and limited the fix to test fixtures only, per instruction.
Used sensible placeholder values for the new Task fields in tests so validation reflects the updated schema without changing behavior under test.
Adjusted the installer renderer so template assets are written under `.opencode/`, matching the runtime contract exercised by doctor/install tests.
