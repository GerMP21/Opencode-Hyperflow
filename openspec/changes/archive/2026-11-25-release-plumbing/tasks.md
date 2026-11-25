# Tasks

## 1. Metadata and history

- [x] 1.1 Replace the `anomalyco` repository/homepage/bugs URLs with `GerMP21/Opencode-Hyperflow`.
- [x] 1.2 Make the manifest version, README status, and CHANGELOG agree; replace the archived change link with the release record.
- [x] 1.3 Add a check that the manifest version has a dated changelog entry; fail the release check when it does not.

## 2. Full gate

- [x] 2.1 Add a `verify` script composing typecheck, lint, docs check, phase check, tests, build, and `release:check`.
- [x] 2.2 Set `prepublishOnly` to the full gate.
- [x] 2.3 Run the same gate in CI on push and pull request.
- [x] 2.4 Extend `release:check` with the installed-shim import, uninstall/backup, and approval-surface checks from the related changes.

## 3. Package contents

- [x] 3.1 Remove `src/assets` from `files`; confirm the packed tarball contains one asset tree under `dist/assets`.
- [x] 3.2 Correct the `exports` map; add a test that every advertised subpath and its `.d.ts` exists.
- [x] 3.3 Decide on source maps and document the tarball size; add the expected file count to the release check.

## 4. CLI surface and verification

- [x] 4.1 Document `metrics`, `--html`, and `-g` in help and README, or remove them.
- [x] 4.2 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run check:phases`, `npm test`, `npm run build`, and `npm run release:check`; record the exit statuses.
- [x] 4.3 Run `npm pack --dry-run` and verify the contents against the specification.
