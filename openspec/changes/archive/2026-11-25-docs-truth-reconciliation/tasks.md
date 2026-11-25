# Tasks

## 1. Shipped-state pages

- [x] 1.1 Rewrite `docs/architecture.md`'s shipped-state table for the OpenCode 2 plugin, 42 tools, 21 commands, schema v1, and the workspace manifest.
- [x] 1.2 Rewrite `docs/plugins.md` for the v2 host contract, one registry, packaged commands/skills, and directory registration.
- [x] 1.3 Rewrite `docs/safety.md` for the ten kinds, enforced phase rules, deploy denial, and the actual agent posture.
- [x] 1.4 Rewrite `docs/migrations.md` and `docs/troubleshooting.md` for schema v1, the migration registry, and the checks that exist.
- [x] 1.5 Rewrite `docs/schemas.md` for state v1 + `.hyperflow/workspace.json`, the ten kinds (`replan`), task `repo`, browser slot, and gate limits.
- [x] 1.6 Change the README banner/status to match the manifest and remove the TARGET/shipped contradiction.

## 2. Links and claims

- [x] 2.1 Replace links to the archived `v1-parity-opencode-2` change with the archive path or the release record.
- [x] 2.2 Correct the `/hf-status` telemetry claim to the CLI `status --metrics` path.
- [x] 2.3 Correct `docs/tools.md` result-envelope and strict-argument claims, or mark them per-tool.
- [x] 2.4 Align `docs/agents.md` read-only-agent and posture counts with the files.

## 3. Checks

- [x] 3.1 Extend `scripts/check-docs.mjs` with stale-marker rejection, relative-link resolution, and schema-version equality.
- [x] 3.2 Add approval-kind validation against `ApprovalKindSchema` and a check that the docs example uses a real status value.
- [x] 3.3 Add tests with a planted stale marker, a broken link, and a wrong schema version, each proving the check fails.

## 4. Asset metadata and verification

- [x] 4.1 Set the remaining `v1.0-target` agent/skill statuses to `released`, or document them as future assets.
- [x] 4.2 Run `npm run docs:check`, `npm run typecheck`, `npm run lint`, `npm run build`, and `npx vitest run`; record the exit statuses.
