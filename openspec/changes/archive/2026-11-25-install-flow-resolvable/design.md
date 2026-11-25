# Design

## Context

`template-renderer.renderPluginEntryAsset` writes `export { default } from "opencode-hyperflow"` into `.opencode/plugins/hyperflow/index.js`. `installHyperflow` writes it without checking resolution. `pluginPackageCheck` (`src/installer/doctor.ts:446-457`) resolves `${PLUGIN_PACKAGE_NAME}/package.json` with `createRequire` and returns `warn` on failure; `doctor.ok` ignores warnings (`:335`). The release check installs the packed tarball as a dependency, which is why the package works there while the README flow does not.

## Goals / Non-Goals

**Goals:**

- A completed install can be loaded by the host.
- An installation that cannot load fails loudly with the fix.
- `doctor` agrees with the install verdict.
- The release gate proves the packed tarball loads from the installed directory.

**Non-Goals:**

- Installing dependencies automatically over the network by default.
- Changing the plugin registration form (still a directory entry under `plugins`).
- Bundling the implementation into the plugin directory.

## Decisions

### D1: Verify resolution at install time

After rendering the shim, call `createRequire(join(pluginDirectory, "package.json")).resolve("opencode-hyperflow/package.json")`. On failure, do not finalize: report a blocker with the package command and exit non-zero. For dry runs, report the check but do not fail the dry run (nothing is written).

Alternative: run `npm install --save-dev opencode-hyperflow@<version>` from the installer. Rejected as the default: it adds a network and package-manager side effect to an installer that currently only writes files. Offer it as an explicit `--install-package` if needed.

### D2: README documents the two-step flow

```bash
npm install --save-dev opencode-hyperflow
npx opencode-hyperflow install
```

The `npx` form remains valid for a project that already has the dependency. Remove the implication that `npx` alone is sufficient.

### D3: Doctor severity

`PLUGIN_PACKAGE_UNRESOLVED` becomes a `fail`. The message names the command. A separate check can remain a warning only if the package is resolvable but the version is untested.

### D4: Release gate imports the shim

Extend `scripts/release-check.ts` to install the packed tarball into a temp project, run the installer, and `import()` the installed entry, asserting it exports the plugin definition. Add the same step to CI and `prepublishOnly`.

### D5: Opt-out for deliberate offline installs

If an offline install must register a directory before the dependency exists, `--allow-unresolved` records the warning and exits 0, but doctor still fails until the package is added. The default remains failure.

## Risks / Trade-offs

- **Two-step install is less convenient than one command** → it is honest; the failure it prevents is a plugin that appears installed and does nothing.
- **`createRequire` resolution differs from the host's resolver** → both use Node resolution from the same directory; the release-check import is the end-to-end proof.
- **Monorepos may hoist the package** → the check walks up exactly as Node does, so a hoisted dependency passes.
