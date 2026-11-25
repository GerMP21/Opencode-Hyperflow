# Tasks

## 1. Validator

- [x] 1.1 Add a frontmatter permission parser and `validateAgentPosture` that rejects `edit: allow` and `bash: allow` (including a wildcard map).
- [x] 1.2 Return the file, key, and value for every violation.
- [x] 1.3 Add a unit test for allowed, denied, and planted-violation files.

## 2. Fix the shipped agents

- [x] 2.1 Set `edit: ask` on the eight agents that currently declare `allow`.
- [x] 2.2 Set `bash: ask` on `build-engineer` and `test-strategist`; keep any specific safe allow only if documented.
- [x] 2.3 Keep `edit: deny` on the read-only agents and list them in the docs.

## 3. Wire the check

- [x] 3.1 Run the validator in `installHyperflow` before writing and in `doctor` against installed files.
- [x] 3.2 Add it to `scripts/release-check.ts` and `tests/assets/inventory.test.ts`.
- [x] 3.3 Add an install/doctor test where a widened installed agent fails.

## 4. Docs and verification

- [x] 4.1 Update `docs/agents.md` and `docs/safety.md` with the real posture and the seven read-only agents.
- [x] 4.2 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run build`, `npx vitest run`, and `npm run release:check`; record the exit statuses.
