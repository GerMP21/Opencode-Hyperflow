# Tasks

## 1. Operation classification

- [x] 1.1 Replace the deploy/migration/delete/commit regexes with an argv classifier that reads the executable and first subcommand.
- [x] 1.2 Add the explicit deploy deny set (`docker compose up`, `helm upgrade|install`, `pulumi up`, `terraform apply`, `kubectl apply|create`, `aws s3 sync --delete`, and the named hosting deploys).
- [x] 1.3 Keep `shell` and `read` distinct; make read-only executables (`rg`, `grep`, `cat`) `read` regardless of arguments.
- [x] 1.4 Add tests for each deny entry, `rg deploy docs/`, `git -C /repo commit`, and `npm install left-pad`.

## 2. Command-running tools

- [x] 2.1 Change `hf_run_tests` and the `hf_run_*` family to a `kind` enum read from the test map, with `command` accepted only when it exactly matches a configured command.
- [x] 2.2 Refuse an unknown kind or an unconfigured command with the accepted values.
- [x] 2.3 Update every internal caller (`verify`, `testmap`, lifecycle) and the contract tests.

## 3. Guard and audit

- [x] 3.1 Classify command-bearing HyperFlow tool calls with the same argv classifier and refuse a deploy operation.
- [x] 3.2 Append an audit event for every deploy refusal, including tool-routed attempts.
- [x] 3.3 Add guard tests for `docker compose up -d`, `helm upgrade --install`, `pulumi up`, and a read-only `rg deploy`.

## 4. Docs and verification

- [x] 4.1 Update `docs/safety.md`, `docs/tools.md`, and `docs/commands.md` with the allowlisted command contract and the resolved-operation denial.
- [x] 4.2 Extend the release check with a tool-routed deploy refusal.
- [x] 4.3 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run build`, `npx vitest run`, and `npm run release:check`; record the exit statuses.
