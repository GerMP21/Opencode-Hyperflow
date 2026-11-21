---
name: release-checklist-writer
description: Produces the release artifact set, rollback plan, and checklists without performing a release
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill when a verified project is ready to ship, to write the release artifacts and the human checklist that turns readiness into a deliberate release.

## Required Artifacts

- CI configuration under `.hyperflow/ci/`, one file per detected provider.
- Release notes at `.hyperflow/release.md`.
- A rollback plan at `.hyperflow/rollback.md`.
- A migration checklist and an observability checklist, written under `.hyperflow/` beside the release notes.
- Links from the release notes to both checklists.

## Content Rules

- Name the version and the previous version; for a first release, say so explicitly instead of comparing against an unknown baseline.
- Summarize features, fixes, and breaking changes since the previous release, derived from task and plan history rather than restating the version file.
- Record environment variables added, removed, or changed, with their defaults and whether they are required.
- List migrations with order, reversibility, and the command that applies each one.
- State known limitations and the manual QA steps a human must still perform.
- Write the rollback plan as ordered steps with the condition that triggers it and how to verify the restore.
- Reference the observability signals an operator watches after release.

## Gate and Approval Rules

- Refuse to write artifacts while any required gate is failing, and name every blocking gate.
- Refuse on a dirty working tree unless the user explicitly confirms; list the modified paths.
- Emit publishing, tagging, and deploying only as checklist instructions with the approval each requires.
- Never perform a tag, push, publish, release creation, or deployment; HyperFlow does not deploy this project.
- Keep deployment denied by default and record any approval that later permits a checklist step.

## Output

- `.hyperflow/ci/`, `.hyperflow/release.md`, `.hyperflow/rollback.md`, the migration checklist, and the observability checklist, all non-empty.
- `hf_generate_release_notes` for the notes; the checklists are authored, not generated as empty scaffolding.

## Quality Checklist

- Every required artifact exists and has content.
- Release notes describe changes, not just a version number.
- Every checklist item names an action and its approval.
- No artifact contains an automatic deploy or production credential.
- Rollback steps are ordered and verifiable.
