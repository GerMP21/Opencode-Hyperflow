# Proposal

## Why

The package cannot be published as the repository it claims to be. `package.json` points `repository`, `homepage`, and `bugs` at `github.com/anomalyco/opencode-hyperflow`, which does not exist; the actual remote is `GerMP21/Opencode-Hyperflow`. The manifest says `0.1.0`, the README says HyperFlow v1.0 ships with no remaining gap, and `CHANGELOG.md` keeps v1.0 under `[Unreleased]` and links the archived `openspec/changes/v1-parity-opencode-2/`. CI runs typecheck, lint, docs, phases, tests, and build but never `npm run release:check`; `prepublishOnly` only builds. The tarball also ships `src/assets` (80 duplicate files) alongside `dist/assets`, and its `./dist/*` export maps types to the wrong path.

## What Changes

- Correct the repository, homepage, and bugs URLs.
- Make the version, README status, and changelog agree; cut `1.0.0` only when the release gate passes, and replace the archived change link with the release record.
- Run the full qualification before publish: typecheck, lint, docs check, phase check, tests, build, and `release:check` in `prepublishOnly` and in CI.
- Extend the release check with the install/import, uninstall/backup, and approval-surface checks the P0 changes add.
- Publish only the runtime surface: drop the duplicate `src/assets` entry from `files`, keep `dist/assets`, and correct the `exports` map.
- Add `metrics` and the documented flags to the CLI help/README, or remove them from the surface.
- Add a check that the manifest version has a matching changelog entry.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `release-automation`: publish runs the full gate; package metadata names the real repository; the published tarball is the runtime surface.

## Impact

- `package.json` (URLs, files, exports, scripts), `.github/workflows/ci.yml`, `scripts/release-check.ts`
- `README.md`, `CHANGELOG.md`, `docs/plugins.md`, `docs/troubleshooting.md`
- `src/cli.ts` help and `src/cli/parse.ts`
- Tests: release check, a manifest/changelog consistency test
