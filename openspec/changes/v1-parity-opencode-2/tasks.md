# Tasks

Scope is fixed: all 17 capabilities ship. If a group overruns, the estimate moves, not the scope. Reference `specs/` for what to build and `design.md` for how.

## 0. Spikes — prove the risky unknowns first

- [x] 0.1 Register three tools on an OpenCode 2 host — one flat schema, one nested schema converted from zod, one large result — and verify all three appear under one namespace and execute in a scratch session
- [x] 0.2 Run a child session in an isolated working copy that implements one one-file task, and verify it completes and merges cleanly across 10 scripted runs, recording the success count
- [x] 0.3 Abate one function body via the TypeScript compiler API in a fixture repo, and verify the test fails for behavioural reasons rather than a compilation error
- [x] 0.4 Record all three spike results under `openspec/changes/v1-parity-opencode-2/evidence/`, and verify the parallel-execution go/no-go decision is written down before wave 4 starts

## 1. Host port skeleton — plugin-host, tool-contracts

- [x] 1.1 Replace the V1 SDK dependency with `@opencode/plugin` 2.x, and verify `npm ci` exits 0 and no source file references the retired SDK
- [x] 1.2 Create the host adapter runtime that resolves the project root and the shared artifact/kernel handles, and verify a unit test resolves the root from the host location and falls back to an explicit argument
- [x] 1.3 Build the tool registry as one entry table with a zod-to-JSON-Schema conversion, and verify a table-driven test enumerates every entry and converts every schema without error
- [x] 1.4 Export a real plugin definition from the package entry point that registers the tool registry on load, and verify a scratch project on OpenCode 2 loads the plugin and lists its tools
- [x] 1.5 Give every tool a single stable name under one namespace, and verify the host listing contains no duplicates and no tool outside the registry
- [x] 1.6 Delete the broken V1-shaped tool wrappers and plugin stubs, and verify no file in `src/` references the retired hook names
- [x] 1.7 Add a registry contract test that invokes every entry against a fixture root, and verify the test fails when one entry's argument shape is deliberately wrong
- [x] 1.8 Replace the single implementation tool with the three lifecycle tools, and verify the first refuses to start when the target test already passes and the third stops after the repair limit
- [x] 1.9 Restrict the state-writing tool so it cannot set the workflow phase, and verify an attempt to set the phase is refused and reported

## 2. Asset consolidation — asset-surface

- [x] 2.1 Harvest the PRD name lists for agents, command prompt bodies, and skills into a checklist file, and verify the checklist matches the PRD's mandated counts
- [x] 2.2 Write the five missing agents, and verify a test asserts all sixteen agent names resolve to an installed file with valid frontmatter
- [x] 2.3 Write the twenty-one missing skills, and verify each skill directory contains a skill file above the minimum length and with valid frontmatter
- [x] 2.4 Package the command prompt bodies and skill content with the plugin while keeping agents as installed files, and verify the installer copies only agent files into a project
- [x] 2.5 Delete the never-shipped stub tree and its inventory test, and verify no source file references the deleted path
- [x] 2.6 Add an inverted inventory test that fails on any scaffold marker and on any missing agent, command body, or skill, and verify it fails against a planted marker. It must also assert that every command's declared agent resolves to an installed agent
- [x] 2.7 Fix the three command templates that reference agents which do not exist, and verify every command's declared agent resolves

## 3. Kernel authority and command surface — workflow-phases, command-surface

- [x] 3.1 Make the kernel the only writer of the workflow phase and add a repository check that fails when a phase is written outside the core, and verify the check fails against a deliberately added direct write
- [x] 3.2 Move the fourteen existing command modules onto the kernel, and verify each command's existing test stays green after its own migration
- [x] 3.3 Implement the seven missing command modules, and verify each one has a test and reaches the phase its PRD section requires
- [x] 3.4 Register the twenty-one commands programmatically with kernel preflight, and verify an unmet precondition returns the blockers and leaves the project state unchanged
- [x] 3.5 Register the skills from packaged content, and verify a skill resolves in a project with no skill directory installed
- [x] 3.6 Inject the phase, active blockers, and next legal actions into the session context, and verify the injected block carries those three facts and no raw artifact content
- [x] 3.7 Release every subscription on plugin teardown, and verify a reload registers each hook exactly once and modifies no project file

## 4. Installer and CLI — installer-cli

- [x] 4.1 Shrink the installer to agent files and create the full PRD artifact directory set, and verify a fresh install produces the PRD tree
- [x] 4.2 Replace the fabricated asset counts with measured counts, and verify a test asserts the real installed count rather than a floor
- [x] 4.3 Implement the three missing doctor checks — plugin registration, configured test command, configured lint command — and verify each has its own test
- [x] 4.4 Make the config merge preserve comments and existing plugin entries while writing the current key, and verify a config with comments and a legacy entry survives unchanged apart from the new entry
- [x] 4.5 Add the init, status, and export commands to the CLI, and verify each runs and produces its documented output
- [x] 4.6 Ensure a dry run writes nothing, and verify the project tree is byte-identical after a dry-run install
- [x] 4.7 Correct the package file and export lists so the published package carries everything the plugin loads, and verify a pack dry run lists the agents, command bodies, and skills

## 5. Gates, safety, and the v0.2/v0.3 workflows — quality-gates, safety-approvals, change-workflows, advanced-quality

- [x] 5.1 Add threshold and maximum fields to the gate record, and verify a schema test accepts a gate with and without them
- [x] 5.2 Implement the six missing gates — fuzz smoke, ablation sensitivity, security review, spec drift, behaviour drift, open questions resolved — and verify each has a passing and a failing fixture
- [x] 5.3 Replace the three weak gates with verdicts derived from the authoritative records, and verify the spec, approval, and question gates no longer pass on file existence alone
- [x] 5.4 Parse the coverage percentage and compare it against the threshold, and verify a fixture reporting seventy percent is judged against the threshold rather than the command's exit code
- [x] 5.5 Persist per-gate evidence and reference it from the verification report, and verify every reported gate resolves to an existing evidence path. `setup-required` is distinct from `failed`: it is never listed as a failure, and a required gate that has not passed keeps the project out of `VERIFIED`
- [x] 5.6 Make all ten approval kinds requestable and record the grants durably, and verify each kind has a test and survives a restart
- [x] 5.7 Enforce the phase-scoped permission table, and verify each of the nine rows has a test asserting the permitted and refused operations
- [x] 5.8 Implement the bugfix workflow so a production-code edit is refused until the regression test has been observed failing, and verify the refusal names the missing precondition
- [x] 5.9 Implement the refactor workflow so a production-code edit is refused until characterisation tests exist and are judged sufficient, and verify the workflow emits behaviour-drift evidence
- [x] 5.10 Feed fuzz inputs to the project's target instead of generating strings beside it, and verify the harness receives the recorded cases and the run is reproducible from its seed
- [x] 5.11 Add AST-aware ablation with the string-based path retained as a fallback, and verify the mode used is recorded and the source file is provably restored even when the run fails partway
- [x] 5.12 Wire the ablation-sensitivity gate into verification so a surviving mutant fails the project, and verify a fixture with a surviving mutant does not reach the verified phase

## 6. v1.0 features — plan-comparison, workflow-telemetry, release-automation, browser-e2e, multi-repo, parallel-execution

- [x] 6.1 Produce a comparison artifact on every re-plan that enumerates changed assumptions, risk deltas, spec-coverage delta, and task-graph impact, and verify it is derived from the recorded plan structures
- [x] 6.2 Link each plan version to the plan it supersedes and preserve earlier versions unmodified, and verify a two-version history shows both plans and the chain
- [x] 6.3 Detect conflicting decisions and link them through the supersede chain, and verify two conflicting decisions produce a link instead of coexisting silently
- [x] 6.4 Capture workflow events into an append-only store inside the project, and verify an interrupted write leaves earlier events readable
- [x] 6.5 Aggregate the events into a project summary that answers the speed, quality, token-efficiency, and adoption questions, and verify a metric that cannot be measured is reported as unavailable rather than estimated
- [x] 6.6 Produce a static dependency-free report from the summary, and verify it renders with no network access and no external asset
- [x] 6.7 Implement the ship command so a failing required gate blocks it and names the blocking gates, and verify the refusal leaves the project not ship-ready
- [x] 6.8 Generate the release artifact set at the PRD paths — CI configuration for the detected providers, release notes, rollback plan, migration checklist, observability checklist — and verify each file exists at its specified location
- [x] 6.9 Derive the generated CI configuration from the detected stack and the project's configured gates, and verify a fixture with a configured gate produces a workflow containing that step
- [x] 6.10 Ensure ship never deploys: publishing, tagging, and deployment appear only as instructions gated on explicit approval, and verify a deploy request during the release phase is denied
- [x] 6.11 Add a browser end-to-end slot to the test map that prefers an existing framework and records a missing dependency instead of installing one, and verify no install is attempted
- [x] 6.12 Add an optional browser gate that reports setup-required when nothing is configured and fails when a configured suite fails, and verify both cases
- [x] 6.13 Add the workspace manifest and let a task name the repository it belongs to, and verify the scheduler respects that boundary and refuses a task naming an unregistered repository
- [x] 6.14 Detect the stack per registered repository and roll the per-repository gate results into one aggregate report, and verify a two-repository fixture reports both
- [x] 6.15 Allow PRD ingestion from a registered repository while still refusing paths outside every registered repository, and verify both cases
- [x] 6.16 Migrate a single-repository project to the workspace manifest without data loss, and verify the state, artifacts, and gates are unchanged after migration
- [x] 6.17 Start a task only when all its dependencies are complete, and verify a dependent task never begins before its prerequisite in a dependency fixture
- [x] 6.18 Never run two tasks concurrently that touch the same files, and verify a shared-file fixture serialises those tasks
- [x] 6.19 Execute concurrently runnable tasks in isolated copies and merge the results back deterministically, and verify a merge conflict leaves the affected task blocked and reported rather than discarded
- [x] 6.20 Resume an interrupted parallel run without redoing completed tasks, and verify the resumed run skips the completed ones
- [x] 6.21 Bound and configure the concurrency limit, and verify an out-of-range value is refused
- [x] 6.22 Record every task outcome in the scheduler results artifact and in the project metrics, and verify a run with a failure and a blocked task records both
- [x] 6.23 Stop the loop command at a checkpoint, a blocker, or the repair limit even when more tasks are ready, and verify it stops and reports which condition stopped it

## 7. Documentation and release history — docs-truth

- [x] 7.1 Rewrite the README so every asset count, command name, and tool field matches the shipped surface, and add `npm run docs:check` to verify the documented counts against the installed inventory
- [x] 7.2 Correct the reference documents so no command, agent, skill, tool, field, or path is documented that does not exist, and verify the check fails against a planted phantom entry
- [x] 7.3 Retract the completion claims in the legacy completion document and create the missing release-history and licence files, and verify the retraction is stated plainly rather than quietly edited
- [x] 7.4 Document the minimum supported host version and mark older major versions unsupported, and verify the documentation check fails when the stated version is below the package requirement
- [x] 7.5 Distinguish supported features from scaffolded or unsupported ones across the documentation, and verify every scaffolded feature in the tree is listed as unsupported
- [x] 7.6 Publish the release history for this change with the versions, dates, and behaviour changes, and verify each entry corresponds to a released package version
- [x] 7.7 Re-baseline the shipped-state columns, the asset inventory, and the documentation check once the implementation lands, and verify the check passes against the implemented inventory rather than the current one

## 8. Integration and release qualification

- [x] 8.1 Run the complete PRD-to-verification journey end to end against two example stacks, and verify both journeys produce the full artifact set and reach the verified phase
- [x] 8.2 Correct the release-qualification script to use the real command modules instead of the ones that never existed, and verify the script's fixture writes no longer touch tracked files
- [x] 8.3 Run the full verification set — typecheck, lint, tests, build, and the release qualification — and verify every one exits 0
- [x] 8.4 Confirm the twenty PRD acceptance criteria against the finished system one by one, and verify each is either demonstrated by a recorded run or explicitly documented as not applicable
- [x] 8.5 Record the final evidence bundle for the change, and verify the bundle contains the run logs, the spike results, and the acceptance-criteria checklist

## Workflow follow-up

- Archive the OpenSpec change once the review requirements are satisfied and the evidence bundle is complete.
- Verify the archived result reproduces the main specs from the change deltas.
