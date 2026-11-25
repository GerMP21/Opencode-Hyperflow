# Tasks

## 1. Install-time resolution

- [x] 1.1 After rendering the plugin shim, resolve `opencode-hyperflow/package.json` from the plugin directory with `createRequire`.
- [x] 1.2 On failure, return an `ok: false` install with a blocker naming `npm install --save-dev opencode-hyperflow`; write no success result.
- [x] 1.3 Add `--install-package` and `--allow-unresolved` only if the design accepts them; default is the hard failure.
- [x] 1.4 Add tests: install with the package present succeeds; install without it fails and names the command; dry run reports without writing.

## 2. Doctor and docs

- [x] 2.1 Make `PLUGIN_PACKAGE_UNRESOLVED` a failing check and update the exit-code test.
- [x] 2.2 Update `README.md` to the two-step install and correct the runtime-dependency claim (`zod`).
- [x] 2.3 Update `docs/plugins.md` and `docs/troubleshooting.md` with the resolution check and the fix.

## 3. Release gate

- [x] 3.1 Extend `scripts/release-check.ts` to install the packed tarball into a temp project, run the installer, import the installed entry, and assert the plugin definition loads.
- [x] 3.2 Run the new check in CI and add it to `prepublishOnly`.
- [x] 3.3 Add a release-check case for the missing-dependency refusal.

## 4. Verification

- [x] 4.1 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run build`, `npx vitest run`, and `npm run release:check`; record the exit statuses.
