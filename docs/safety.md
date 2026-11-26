# Safety and Permission Model

> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the behaviour shipped in package version `1.0.0-rc`.
> The **Current shipped state** section at the end states what the package ships today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

HyperFlow's safety model is a permission posture, a set of phase-scoped rules, ten approval kinds, and a kernel that refuses to move a project through a gate it has not passed. Reads happen without a prompt. Writes, shell commands, installs, migrations, deletions and commits ask. Deployment is denied, in every phase, always.

---

Browser automation follows the same rule as any other capability: it is used only when the host already provides it. HyperFlow does not install a driver, does not write an MCP server definition, and does not enable a server the user disabled. A project with a browser stack and no configured server reports the absence; it does not create one.

A plan approval belongs to the decisions the plan was approved with. Recording an accepted decision after approval clears the plan approval and leaves the specification approval alone; the next implementation entry and verification report the missing plan approval until the plan is re-approved or re-planned.

A specification approval belongs to the specification set it was granted for. Writing or changing a project specification after approval clears both the spec approval and the plan approval, and a specification write outside the PRD-ingestion and spec phases is refused. Change-workflow specifications (`SPEC-BUG-*`, `SPEC-REFACTOR-*`) are exempt because their commands own the approval for the change they create.

## Default permission posture

The same posture applies in every phase until a phase narrows it. No phase widens it.

| Operation | Default | Notes |
|---|---|---|
| Read project files | Allowed | No prompt, when the active phase permits reading that path |
| Edit files | Ask | Application-code edits additionally depend on the phase |
| Run a shell command | Ask | Destructive commands are refused, not merely prompted |
| Install a dependency | Ask | Requires the install-dependency grant |
| Delete files | Ask | Requires the delete-files grant, scoped to the paths |
| Run a migration | Ask | Requires the run-migration grant |
| Commit changes | Ask | Requires the commit-changes grant |
| Edit security-critical code | Ask | Requires the modify-security-critical-code grant |
| Deploy | Denied | Refused even when a deploy approval is recorded |

An installed agent definition that declares broader edit or shell access than this posture fails the asset check, and the broader declaration does not become the effective rule. The check reads scalar, inline-map, flow-style, and block-map permission declarations at any indentation, strips trailing comments, and rejects a declaration it cannot interpret rather than skipping it. The posture is the contract; agent files may narrow it, never widen it. Seven installed agents narrow it by denying edits: `product-interviewer`, `bdd-writer`, `fuzz-smith`, `release-guardian`, `docs-librarian`, `review-sentinel`, and `security-auditor`; the other nine declare `edit: ask` and `bash: ask`.

---

## The ten approval kinds

Exactly ten kinds are requestable. A request outside this set is refused and no grant is recorded.

| Kind | Category | What a grant unblocks |
|---|---|---|
| Accept atomic specs | Specs | Confirming the drafted specification set |
| Accept architecture plan | Plan | Activating the drafted plan |
| Activate re-planned plan | Plan | Replacing the active plan with a re-planned version |
| Install dependency | Dependency | Adding or updating a package |
| Run migration | Migration | Applying a schema or data migration |
| Modify security-critical code | Security-critical code | Edits to auth, crypto, payment and similar paths |
| Delete files | Deletion | Deleting the paths the grant covers |
| Commit changes | Commit | Creating a commit |
| Deploy | Deploy | Nothing. The kind is requestable and recorded, and it never produces a deployment |
| Allow behavior change during refactor | Refactor | A refactor edit that changes observable behaviour |

A grant records its kind, the resources it covers, and the time it was granted. Grants live in the project's state, so they survive process restarts: a migration approved in one session is still approved when the project is reopened, and still covers the same resources.

Grants are scoped. An approval for one set of paths does not authorise the same operation against a different path. There is no global "yes to everything" grant, and no approval is inherited by an operation the user did not see.

Approval history is inspectable in chronological order, with kind, covered resources and timestamp for each entry.

### The loop requests, never grants

`/hf-loop` uses only the request half of the approval system, in every mode. When a worker reaches a gated operation, it calls `hf_request_approval` with the operation's kind and the exact resources it covers — a package name, a migration name, the paths to delete — then stops without performing the operation. When the loop's own preflight is blocked by a missing `specs`, `plan`, or `dependency` approval, the loop records that pending request itself. In both cases the run reports the request's identifier and its covered resources, reuses an equivalent pending request instead of creating a duplicate, and stops. It never calls the resolution path, never infers a grant, and never treats a pending request as an approval: the decision is the user's. The user resolves a request with `npx opencode-hyperflow approvals approve <id>` (or `reject`); `hf_resolve_approval` is deliberately not a model tool.

---

## The phase-scoped safety table

Nine phases, each with what it permits and what it refuses. A write or operation outside the active phase's declaration is refused, and the refusal names the phase, the attempted target and the rule that blocked it.

| Phase | Permitted | Refused |
|---|---|---|
| PRD ingestion | Read the provided PRD; edit under `.hyperflow/` | Application-code edits; deploy |
| Spec | Edit under `.hyperflow/`; read the PRD artifacts | Application-code edits; destructive shell commands; deploy |
| Planning | Read application code; edit under `.hyperflow/` | Application-code edits; deploy |
| Re-plan | Edit plans and decisions under `.hyperflow/`; preserve previous plans | Application-code edits; overwriting a previous plan; deploy |
| Implementation | Edit application code; run shell commands with approval; install dependencies with approval; run migrations with approval | Deploy |
| Bugfix | Application-code edits once a regression test reproducing the defect exists and is traceable to the bug specification | Application-code edits before that test exists; deploy |
| Refactor | Application-code edits once characterization tests exist or are confirmed sufficient; behaviour-changing edits with the behavior-change grant | Application-code edits before characterization coverage is settled; behaviour changes without a grant; deploy |
| Verification | Read application code, tests, gate evidence and review artifacts; run test commands with approval | Edits to application code by reviewing agents; deploy |
| Release | Generate CI configuration and release artifacts: release notes, rollback plan, migration checklist, observability checklist | Deploy; any publish, tag or deploy action performed on the user's behalf |

Three rows carry a gate, not just a permission:

- **Bugfix** is regression-first. The edit is refused until a regression test exists and has been observed failing; the refusal names the missing test, and bug-specification traceability is preserved in the resulting artifact.
- **Refactor** is characterization-first. The edit is refused until characterization tests exist or existing tests are confirmed sufficient. A change to observable behaviour needs an explicit `allow behavior change during refactor` grant, and the grant is linked to the edit it authorised.
- **Verification** is read-only for reviewing agents. The security-review gate reads the code and writes only its review artifact; it never mutates the project it inspects.

Release is the only phase that produces shipping artifacts, and it stops at artifacts. Deployment is not a permission level, it is a wall.

### How deploy denial is decided

Denial is decided from the parsed action — the executable, its subcommand, and any script target — not from a keyword anywhere in the string. `docker compose up`, `docker compose -f docker-compose.yml up`, `docker stack deploy`, `helm upgrade --install`, `pulumi up`, `terraform apply`, `kubectl apply`, `kubectl set image`, `aws cloudformation deploy`, `aws s3 sync --delete`, and the named hosting deploys are denied in every phase. So are launcher-wrapped forms (`npx vercel --prod`, `pnpm dlx wrangler deploy`, `xargs docker compose up`, `timeout -s KILL 5 docker compose up`), indirect forms (`eval`, `find -exec`, a nested `sh -c`, command substitution), and deploy-script invocations (`npm run deploy`, `make deploy`, `bash scripts/deploy.sh`, `./scripts/deploy.sh`). A read-only command that merely mentions the word — `rg deploy docs/`, `cat docs/migration.md`, `docker compose ps`, `git log --grep=deploy` — is a read and is not refused.

A command-bearing HyperFlow tool is not a shell escape hatch: `hf_run_tests` runs a configured test kind, `hf_run_lint` runs the configured lint command, and the other `hf_run_*` tools likewise read their command from `.hyperflow/test-map.json`. The tool schemas do not accept an arbitrary command, and the command that is about to run is classified again at the spawn seam: a configured deploy is refused even though the guard never saw the string. Every deploy refusal is appended to `.hyperflow/audit.log` as `deploy.refused`.

Every HyperFlow tool declares its effect. Artifact and state writers are evaluated as `edit-hyperflow`, command executors as `shell`, and only readers as `read`. A non-read HyperFlow tool called before `.hyperflow/state.json` exists is refused and names `/hf-init`; it does not create the state tree as a side effect. The registry contract test fails if an entry declares no effect.

---

## Enforcement layers


Four layers, each doing a different job. None of them is prompt text alone.

| Layer | What it does | What it guarantees |
|---|---|---|
| Workflow kernel | Owns the transition table and preconditions; the only writer of `state.phase` | An illegal transition is refused, and a phase never advances on unpassed gates |
| Permission assertion API | Gates the operation itself: deletion, install, migration, commit, security-critical edit | No grant, no operation; a refusal leaves the project unchanged |
| Session context | Puts the active phase's rules — allowed paths, approval-required operations, denied operations — into the model's context | The rules the model sees are the rules that are enforced, refreshed on phase change |
| Audit log | Appends every transition, grant, gate evaluation and refusal | The workflow's history is inspectable, and a refusal is evidence rather than a message |

Command preflight sits on top: every `/hf-*` command checks phase legality, approvals and gate state before any model turn, so a command that should not run writes nothing and reports why.

### The honest boundary

HyperFlow cannot prevent the model from using the host's own edit and bash capabilities on application code. The host exposes those tools, and a plugin does not own them. What HyperFlow guarantees is that every phase transition and every gate artifact is kernel-gated, so a bypass leaves the workflow visibly stuck and shipping blocked.

This is a design limit, not a defect. Anyone who needs more than this needs the host to hand the plugin the edit and shell tools themselves — a change to the host, not to this plugin.

---

## What the audit log records

The audit log is append-only at `.hyperflow/audit.log`, and it is part of the project, not a side channel. It records:

| Recorded | Detail |
|---|---|
| Phase transitions | From, to, the command that requested it, the gates cited, the timestamp |
| Refused transitions | Attempted from and to, the rule that refused it, the phase left unchanged |
| Approval requests | Kind, covered resources, requesting operation, time |
| Approvals and rejections | Kind, covered resources, decision, time — the grant record itself |
| Refused operations | Operation, category, phase, the rule that refused it, the missing approval kind |
| Deploy denials | The resolved action, the phase, the outcome — recorded even when every other approval exists |
| Gate evaluations | Gate, status, evidence path, threshold where applicable |
| Artifact writes | Artifact ID and path for created, updated and superseded artifacts |
| Blocks and their clearing | The reason the project entered BLOCKED and what cleared it |
| Install, migration and commit actions | The action and the approval cited for it |

No secrets are written to the audit log, to state files, to artifacts or to error messages.

---

## What a refusal looks like

A refusal names the operation, its category, the approval that would unblock it, and the next legal action. It is never reported to the model or the user as success, and the project is left unchanged:

```text
Refused:  delete files
Phase:    spec
Category: file deletion
Missing:  delete-files approval covering .hyperflow/drafts/
Rule:     spec phase writes are limited to .hyperflow/ artifacts
Next:     request the delete-files approval, or leave the files in place
```

Refusals are structured results, not free text, so a caller can branch on them and a test can assert them. The paths that were not deleted, the dependency that was not installed, the commit that was not created — all are listed in the refusal.

A refusal blocks rather than advances. When the refusal leaves the phase unable to proceed, or happens outside any defined phase, the project enters or stays in `BLOCKED` with a recorded reason, and the block is visible to the next session before any further action is taken.

---

## Recovering from a blocked state


A blocked project is not a broken project. The recovery path is the same in every case: find the block, clear the cause, resume the command.

1. **Read the block.** `/hf-status` reports the phase, the blocking reasons, the refusing rule and the next legal actions. A new session sees the same block in its injected context before it does anything else.
2. **Clear the cause.** Answer the open question, confirm the specification, fix the failing gate, add the regression test, provide the characterization tests, or request the approval kind the refusal named. Each of these is an action the workflow already defines; none requires editing state by hand.
3. **Grant the approval if that is the cause.** Approvals are explicit and scoped. Granting `run migration` for one migration does not grant the next one.
4. **Re-run the command.** A command refused by preflight is repeatable: after the cause is cleared, the same invocation reports the same preconditions and now proceeds. Preflight leaves state and artifacts unchanged, so repeating it is safe.
5. **Reset only for damage.** `/hf-reset soft` clears transient logs, `/hf-reset task` resets the current task, and `/hf-reset full` backs the state up and clears everything, after explicit approval. Reset is for a corrupt or abandoned project, not for a block with an identified cause.

Editing `phase` in `.hyperflow/state.json` is not a recovery path. The phase value is only meaningful together with the transition record and the gate evidence behind it, and the kernel refuses transitions from a phase it never moved the project into. If the state file itself is unreadable, the project enters BLOCKED and `npx opencode-hyperflow doctor` reports what is wrong.

---

## Current shipped state

| Area | Shipped today |
|---|---|
| Default posture | Read allow; edit ask and bash ask for nine agents; seven read-only agents deny edits; an installed agent declaring `allow` fails the asset check. |
| Approval kinds | Ten requestable kinds, recorded durably with kind, resources and timestamp; `replan` is the re-planned-plan kind. |
| Phase-scoped rules | The nine-row table is enforced by the tool guard for edit, shell, install, delete, migration, commit, and deploy; phase paths narrow it. |
| Deploy denial | Decided from the parsed operation (executable and subcommand), including composed and tool-routed forms; recorded as `deploy.refused`; a deploy approval has no effect. |
| Deletion, migration, commit | Refused without a grant for that kind and those resources; the refusal names the missing kind. |
| Approvals | Workers request with `hf_request_approval`; the user resolves with the CLI `approvals approve|reject`; the model has no resolution tool. |
| Refusals | Structured results/errors, recorded in the audit log, never reported as success. |
| Enforcement | Four layers: kernel, tool/permission assertion, session context, audit log. |

## See also

- [Plugin](plugins.md) — the host integration that registers the assertions and injects the phase rules
- [Commands Reference](commands.md) — the preflight each command performs before it does anything
- [Architecture](architecture.md) — where the kernel, the approval records and the audit log sit
- [Schemas](schemas.md) — the state, approval and gate shapes these rules are stored in
- [Troubleshooting](troubleshooting.md) — installation and runtime failures, including lock and recovery cases
