> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
# Task 3 schema findings

- The PRD defines schema version `1`; current schema version is therefore `1`, and the v1 migration is intentionally an identity migration.
- `state.json` stays canonical and compact: it stores phase, project metadata, active/current IDs, approvals, counters, gate statuses, and metrics, not full artifact bodies.
- Artifact bodies remain in separate markdown/json files. Frontmatter validators enforce IDs, and write helpers reject filename/ID mismatches before serialization.
- The PRD only enumerates illegal transitions, not a complete transition graph. Validation rejects the explicit illegal transitions while allowing same-phase and other transitions for later workflow tasks to refine.
- Doctor validation is foundational only: it validates `.hyperflow/state.json` and emits structured diagnostics without creating workflow state or mutating the target.
