# Proposal

## Why

The README's only install instruction is `npx opencode-hyperflow install`. The installer writes a plugin directory whose entry does `export { default } from "opencode-hyperflow"`, but does not install the package into the project, so the host cannot resolve the import. An end-to-end install into an empty project succeeds with exit 0, then importing `.opencode/plugins/hyperflow/index.js` fails with `ERR_MODULE_NOT_FOUND: Cannot find package 'opencode-hyperflow'`. `doctor` reports `PLUGIN_PACKAGE_UNRESOLVED` as a warning and still exits 0, so the failure is invisible to the documented verification step. The release check installs the packed tarball as a dependency and proves the package itself is fine; the missing piece is the documented flow and the doctor severity.

## What Changes

- The installer SHALL verify that the plugin directory can resolve the installed implementation package. When it cannot, the install SHALL fail with a blocker naming the exact command to add the package, instead of writing an unloadable registration.
- The README SHALL document the two-step flow: add the package as a project dev dependency, then run the installer. The `npx` form is documented only for projects that already have the dependency.
- `doctor` SHALL treat an unresolvable plugin package as a failure, not a warning.
- The release check and CI SHALL install the packed tarball into a temp project and import the installed shim, so this regression cannot return.
- Add an explicit `--allow-unresolved` (or equivalent) only if a deliberate offline install needs it; the default is a hard failure.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `installer-cli`: a completed install produces a loadable plugin or fails; doctor fails on an unresolvable package.
- `plugin-host`: the registered plugin directory resolves the implementation package it re-exports.
- `docs-truth`: the documented install path includes adding the package dependency and yields a loadable plugin.

## Impact

- `src/installer/install.ts`, `src/installer/doctor.ts`, `src/installer/config-merge.ts`
- `src/cli.ts` / install options, `README.md`, `docs/plugins.md`, `docs/troubleshooting.md`
- `scripts/release-check.ts`, `.github/workflows/ci.yml`
- Tests: installer E2E, doctor, release check
