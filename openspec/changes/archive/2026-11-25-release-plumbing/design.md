# Design

## Context

`package.json` repository/homepage/bugs use the `anomalyco` organization; `git remote -v` is `GerMP21/Opencode-Hyperflow`. Version is `0.1.0`, README says v1.0, CHANGELOG has `[0.1.0]` and `[Unreleased] — v1.0.0` with links to the archived change. `.github/workflows/ci.yml` runs checks but not `release:check`. `prepublishOnly` is `npm run build`. `files` includes `dist` and `src/assets`; `npm pack` reports 477 files / 2.5 MB unpacked, with 80 duplicate assets and 98 source maps. `exports["./dist/*"].types` is `./dist/*`, not a `.d.ts` path.

## Goals / Non-Goals

**Goals:**

- A publish cannot bypass the gate.
- Metadata and release notes describe the real project and version.
- The tarball contains the runtime surface once.

**Non-Goals:**

- Changing the version strategy beyond making manifest, README, and changelog agree.
- Removing documentation from the package.
- Changing any runtime behavior.

## Decisions

### D1: One gate, two entry points

Define `npm run verify` as `typecheck && lint && docs:check && check:phases && test && build && release:check`. Set `prepublishOnly` to `npm run verify`. Add a CI job that runs the same command. `release:check` keeps its focused assertions; the gate composes it rather than duplicating it.

Alternative: leave CI as-is and rely on a maintainer. Rejected: the audit found the gate was never wired.

### D2: Version decision

Do not bump to `1.0.0` until the P0 changes close. The change adds the consistency rule and the changelog/README edits; the actual version is chosen at release time. If the version stays `0.1.0`, the README must say `0.1.0`, not v1.0. If it becomes `1.0.0`, move the Unreleased section to `1.0.0` with a date and replace the archived change link.

### D3: Package contents

Remove `src/assets` from `files`; `dist/assets` is the shipped copy. Keep `dist`, `README.md`, `docs`, `examples`, `LICENSE`, `CHANGELOG.md`. Exclude source maps only if the package does not need them for debugging; otherwise keep them and document the size. Correct `exports["./dist/*"].types` to `./dist/*.d.ts` or remove the broad branch.

### D4: Gate the gate

`release:check` grows the checks the other changes add: installed shim import, uninstall/backup, approval surface. It should fail with the exact missing check, not a generic assertion.

### D5: Help surface

Either document `metrics`, `--html`, and `-g` in `--help`/README, or remove them. Undocumented working commands are a smaller problem than documented commands that do not work; choose documentation if the commands stay.

## Risks / Trade-offs

- **A full gate makes publish slower** → acceptable; publish is rare and a broken release is worse.
- **Version churn** → the consistency check prevents silent drift.
- **Removing `src/assets` from the tarball** → any consumer importing raw source paths breaks; the package exports `dist`, not `src`, so this is not a supported path.
