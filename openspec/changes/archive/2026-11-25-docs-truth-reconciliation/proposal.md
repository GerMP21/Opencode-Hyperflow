# Proposal

## Why

The shipped code and the documentation disagree about what is shipped. Six pages (`architecture.md`, `migrations.md`, `plugins.md`, `safety.md`, `schemas.md`, `troubleshooting.md`) still carry a "released today" table describing the V1-era package: no plugin factory, 37 wrappers, schema v1, nine approval kinds, no doctor checks. `README.md` says v1.0 ships with "no remaining target gap". `docs/schemas.md` specifies state schema v2 with `workspace.repos[]`, while code is `CURRENT_SCHEMA_VERSION = 1` and workspace lives in a separate `.hyperflow/workspace.json`; it also names an `activate-replanned-plan` kind where the schema uses `replan`. README links to the now-archived `openspec/changes/v1-parity-opencode-2/`. `docs/commands.md` says `/hf-status` reports telemetry, but only the CLI does. `docs/tools.md` promises a stable result envelope and strict argument rejection the code does not provide. `docs:check` passes because it verifies counts and banners, not truth.

## What Changes

- Rewrite the "Current shipped state" sections on the six stale pages to describe the actual shipped package, and remove "Not yet shipped"/V1 claims from pages that describe shipped behavior.
- Rewrite the `docs/schemas.md` state/workspace/approval-kind/task-repo sections to match schema v1 plus `.hyperflow/workspace.json`.
- Fix internal links to archived changes and to files that moved.
- Correct the `/hf-status` telemetry claim to the CLI `status --metrics` path (or implement the slash path; this change corrects the docs).
- Correct `docs/tools.md` claims about result envelopes and strict argument rejection, or mark them as per-tool.
- Align `docs/agents.md` posture/count claims with the actual agents.
- Extend `docs:check` to reject stale target markers on shipped pages, broken internal links, and a schema version that disagrees with `CURRENT_SCHEMA_VERSION`.
- Set the remaining `status: v1.0-target` assets to `released` once they ship, and make the docs example use a real value.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `docs-truth`: shipped-state pages describe the current release; documentation links resolve; schema documentation matches the schema version; automated checks cover these, not only counts.

## Impact

- `docs/*.md`, `README.md`, `CHANGELOG.md` links, asset frontmatter
- `scripts/check-docs.mjs` and a new link/staleness check
- Tests for the documentation check
