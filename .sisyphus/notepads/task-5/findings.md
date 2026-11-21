> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
# Task 5 findings

- Existing CLI was a strict ESM TypeScript entry point with only `doctor` implemented.
- `ArtifactRepository` already exposes validated `.hyperflow/state.json` writes and backup helpers; installer uses those instead of ad-hoc state serialization.
- `src/templates/` currently only contains `.gitkeep`, so `template-renderer.ts` returns managed stub assets until Task 8 provides real templates.
- Conflict policy uses the `hyperflow-managed version=<n>` marker: identical files skip, older managed files update, newer managed files skip, and user files conflict unless `--force` is supplied.
