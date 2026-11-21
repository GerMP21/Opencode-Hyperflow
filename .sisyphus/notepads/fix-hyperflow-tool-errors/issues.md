> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
# Issues

## Issue-001: State validation rejects legacy keys
- Status: In progress
- Impact: Blocks hf_read_state, hf_write_atomic_spec
- Fix: Add migration scrub for testRunners, linters, typecheck

## Issue-002: PRD path crash on Windows-style paths
- Status: Pending
- Impact: Blocks hf_ingest_prd with docs\... paths
- Fix: Add path normalization helper

## Issue-003: /hf-load-prd proceeds without state
- Status: Pending
- Impact: Creates PRD artifacts before initialization
- Fix: Add state precondition check

## Issue-004: hf_validate_specs wrapper contract mismatch
- Status: Pending
- Impact: Validation step reads nonexistent fields
- Fix: Update wrapper to use ok/specCount
