> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
# Decisions

## DEC-001: Preserve strict canonical state
- Context: StateSchema rejects stale keys like testRunners, linters, typecheck
- Decision: Keep StateSchema strict; add migration/scrub logic for legacy keys
- Consequences: Need to update migration path and audit writers

## DEC-002: PRD idempotency policy
- Context: Existing PRD artifacts may already exist when /hf-load-prd runs
- Decision: Derived files (source.md, index.json, extracted-summary.md) may be overwritten for requested PRD path; atomic artifacts must preserve existing IDs
- Consequences: Atomization must check for existing artifacts before writing
