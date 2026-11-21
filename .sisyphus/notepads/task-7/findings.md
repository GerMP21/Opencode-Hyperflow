> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
## 2026-05-17 Task 7 findings

- Stack detection is implemented as a read-only adapter. Artifact writes happen only through explicit init/prompt flows using `ArtifactRepository`.
- Test selection returns schema-compatible `.hyperflow/test-map.json` content and records optional tools such as `fast-check`, `hypothesis`, `proptest`, and `cargo-llvm-cov` as missing dependencies instead of installing them.
- The built CLI needs `scripts/prepare-cli.js` to rewrite `../adapters/` imports after `dist/cli/index.js` is renamed to `dist/cli.js`.
- The required init verification mutates `fixtures/empty-project`; cleanup after the command keeps the committed fixture empty while preserving command evidence.
