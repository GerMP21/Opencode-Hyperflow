# Design

## Context

`isDeployShaped` is a set of regexes over the whole command string (`hooks.ts:24-37`); `resolveShellOperation` tests deploy, then install, migration, delete, commit, and falls back to `shell` (`:159-166`). `shell` is in `implementationOperations` and absent from `implementationApprovals`, so it is allowed without a grant in `IMPLEMENTING`. `hf_run_tests` takes `z.string()` for `command` and runs it (`tool-registry.ts:171`). The guard's HyperFlow-tool branch resolves a command-bearing tool to `resolveShellOperation`, so arbitrary commands are judged as shell.

## Goals / Non-Goals

**Goals:**

- No model-supplied command can deploy or reach a deploy-adjacent action.
- Command-running tools are bound to the project's configured commands.
- Read-only commands are not refused because of a keyword in their arguments.
- Refusals are audited.

**Non-Goals:**

- Sandboxing the host's own shell tool; the host owns that prompt.
- Preventing a project's configured test script from doing something unexpected; that is project code, not a model-supplied command.
- Building a general shell parser for every shell syntax.

## Decisions

### D1: Classify by parsed argv

Tokenize the command with a small shell-aware splitter (quotes and escapes). Classify on `argv[0]` and the first subcommand, not on the full string. `rg deploy docs/` → `read`; `docker compose up` → `deploy`; `helm upgrade --install` → `deploy`; `npm install left-pad` → `dependency-install`; `git -C /repo commit` → `commit`. Unknown executables remain `shell`.

### D2: Explicit deploy deny set

Deny the deploy-adjacent operations explicitly: `docker compose up|start`, `helm upgrade|install`, `pulumi up`, `terraform apply`, `kubectl apply|create`, `aws s3 sync --delete`, `firebase deploy`, `vercel deploy`, `fly deploy`. The set is data, not scattered regexes, so it can be tested and extended.

### D3: Command-running tools take a kind

Change `hf_run_tests` (and the other `hf_run_*` command tools) to accept a `kind` enum (`unit`, `integration`, `bdd`, `lint`, `typecheck`, `coverage`, `browser`) and read the command from the test map. Keep a `command` argument only when it exactly matches a configured command; otherwise refuse. `hf_run_tests` no longer accepts an arbitrary string.

Alternative: keep `command` and run the guard. Rejected: it leaves a model-controlled execution path that must be perfectly classified; an allowlist removes the class.

### D4: Guard as defense in depth

Even with the tool contract, the guard classifies any command-bearing tool call by argv and refuses a deploy operation. The host's own shell tool keeps its prompt and the same classification.

### D5: False positives

`rg`, `grep`, `cat`, `sed -n`, and similar read-only executables are `read` regardless of their arguments. A path containing `migration` is only a migration when the operation is a migration command.

## Risks / Trade-offs

- **Custom test commands break** → they must be recorded in the test map (where they belong); the refusal names the map.
- **A configured test script can still do anything** → documented residual risk; the boundary is model-supplied commands.
- **Shell parsing is hard** → keep the splitter small and test the represented forms; unparsed forms stay `shell`, which is not a deploy path.
