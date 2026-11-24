# Verification run

Date: 2026-11-24

| Command | Exit status | Notes |
|---|---|---|
| `npm run typecheck` | 0 | `tsc --noEmit` |
| `npm run lint` | 0 | `eslint src tests vitest.config.ts` |
| `npm run docs:check` | 0 | 15 pages, 16 agents, 21 command bodies, 37 skills |
| `npm run build` | 0 | assets copied to `dist/` |
| `npx vitest run` | 0 | 63 files, 482 tests, 0 failures |

The fake-executor end-to-end matrix in `tests/workflows/commands/loop.test.ts` covers
serial to done, serial cap, parallel N, mode conflict, incomplete worker, failing
evidence, missing evidence, failure halt, the durable approval request, and the host
permission prompt. The host probe and its live-run limitation are recorded in
`evidence/host-session-approval-probe.md`.
