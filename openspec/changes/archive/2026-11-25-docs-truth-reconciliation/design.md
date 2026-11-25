# Design

## Context

`scripts/check-docs.mjs` enforces the target banner, two closing sections, asset counts, version/status metadata, quick-reference table row counts, and a few named claims. It does not parse the "Current shipped state" tables, internal links, or the schema version. The stale pages were written before the v1 parity implementation and never updated; the README banner still says TARGET while its table says v1.0 ships. `CURRENT_SCHEMA_VERSION = 1`; workspace is `.hyperflow/workspace.json` (`WORKSPACE_MANIFEST_VERSION = 1`); the ten kinds include `replan`; tasks carry an optional `repo`; the test map has an optional `browser` slot; gates carry `threshold`/`maximum`/`durationMs`.

## Goals / Non-Goals

**Goals:**

- Every shipped-state page is true against the code.
- Links resolve.
- The schema page matches the constants.
- The check catches the next drift.

**Non-Goals:**

- Rewriting the PRD or historical retraction.
- Implementing `/hf-status` telemetry (this change corrects the docs; the CLI path is the documented one).
- Changing any runtime behavior.

## Decisions

### D1: One truth table per page

For each page, replace the two-column "released today / target" table with a single "Shipped today" table derived from code and tests. Keep the target column only where a future capability is genuinely not shipped, and label it explicitly as future.

Pages: `architecture.md`, `migrations.md`, `plugins.md`, `safety.md`, `schemas.md`, `troubleshooting.md`. `README.md` banner changes from TARGET to SHIPPED (or the release version once cut).

### D2: Schemas page rewrite

State the actual v1 shape: `version: 1`, `project.root`, no `workspace` field; workspace manifest at `.hyperflow/workspace.json` with `version: 1` and `repositories[]`; the ten kinds with `replan`; task `repo` optional; test-map `browser` optional; gate `threshold`/`maximum`/`durationMs`. Remove the v2 blocks or move them to a clearly labelled future section.

### D3: Links

Replace the archived change links in README/commands/docs with the archive path or the release record. Add a link checker over `README.md`, `docs/*.md`, and `examples/*.md` for relative `.md` targets; ignore external URLs and anchors are checked only within a page.

### D4: Check extensions

`docs:check` gains:
- stale-marker rejection on shipped pages (`Not yet shipped`, `37 wrapper`, `no plugin factory`, `schema v2` when the constant is 1);
- relative-link resolution;
- schema-version equality with `CURRENT_SCHEMA_VERSION`;
- approval-kind names against `ApprovalKindSchema`;
- a test that a planted stale marker and a planted broken link fail.

### D5: Asset metadata

Set `status: released` on the 5 agents and 21 skills still marked `v1.0-target`, or document them as target assets; make the `docs/skills.md` example use a real value. The inventory check already allows both, so this is a truth choice.

### D6: Telemetry wording

`docs/commands.md` `/hf-status` says it reports telemetry. Either add the summary to the slash command (a runtime change, out of scope) or state that the CLI `status --metrics` reports it. Choose the documentation correction here; a follow-up change can add the slash output.

## Risks / Trade-offs

- **Large documentation diff** → split by page group in tasks; each page is independently verifiable.
- **Link checker false positives on anchors** → check file existence first; anchor checking is best-effort.
- **The schema page may need follow-up design** → keep the future section clearly labelled so it cannot be mistaken for shipped.
