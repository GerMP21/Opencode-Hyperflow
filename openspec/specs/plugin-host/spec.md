# plugin-host Specification

## Purpose

Defines how the HyperFlow plugin integrates with an OpenCode 2 host: what it registers, what it injects into a session, what it refuses, and how it presents itself to installation and diagnostics. The host integration is the only runtime every other capability depends on.

## Requirements

### Requirement: OpenCode 2 plugin contract

The package SHALL export a plugin definition that the OpenCode 2 host loads at startup, and MUST NOT rely on the retired V1 plugin signature or V1 hook names. One load SHALL register the plugin's tools, commands, skills, session hooks, and event subscriptions. The declared host SDK range MUST be pinned to a minor whose surface the repository's conformance check covers, and the package MUST NOT accept a newer minor without that check.

#### Scenario: Host loads the plugin

- **WHEN** the host starts in a project where the HyperFlow package is registered
- **THEN** the session exposes the HyperFlow tools, commands, and skills, and every hook name the plugin uses is one the OpenCode 2 contract defines

#### Scenario: A V1 implementation is present

- **WHEN** a plugin implementation declares a V1 signature or V1 hook name
- **THEN** it is rejected at load time and diagnostics report the plugin as not registered, instead of the session silently exposing zero hooks

#### Scenario: Newer host minor is not accepted silently

- **WHEN** the installed host SDK is newer than the minor the conformance check covers
- **THEN** the mismatch is reported before load, rather than the plugin running against an unaudited surface

#### Scenario: Every host call is covered by a signature

- **WHEN** the conformance check runs
- **THEN** every host method and hook name the plugin uses is checked against the installed declarations, including the experimental session surface

### Requirement: Single namespaced tool registry
Every tool the plugin exposes SHALL be an entry in one registry and SHALL be registered with the host under the HyperFlow tool namespace; the exposed name set MUST contain no duplicates and no tool outside that registry.

#### Scenario: Namespace is inspected
- **WHEN** the host lists the tools registered by the plugin
- **THEN** every listed name belongs to the HyperFlow namespace, no name appears twice, and the total equals the number of registry entries

#### Scenario: Two entries claim one name
- **WHEN** the registry contains two entries with the same tool name
- **THEN** plugin load fails with a diagnostic naming the duplicated entry rather than registering one of them arbitrarily

### Requirement: Commands registered programmatically

All HyperFlow slash commands SHALL be registered with the host at plugin load, each with a stable name, a description, and an owning agent, and MUST NOT require command files to be installed into the project. After preflight passes, the plugin SHALL switch the session to the owning agent before sending the packaged prompt body. A command whose owning agent is missing MUST fail registration rather than run under an arbitrary agent.

#### Scenario: Project has no command files

- **WHEN** the plugin is loaded in a project that contains no installed HyperFlow command files
- **THEN** all 21 `/hf-*` commands are available in the host command surface

#### Scenario: Command prompt source

- **WHEN** a registered command is invoked
- **THEN** its prompt body comes from content packaged with the plugin, not from a file in the user's project

#### Scenario: Command runs as its owning agent

- **WHEN** a command with a declared agent passes preflight
- **THEN** the session is switched to that agent before the prompt body is delivered

#### Scenario: Missing owning agent

- **WHEN** a command's declared agent is not installed
- **THEN** registration fails with the command and the missing agent named

#### Scenario: Worker session names its agent

- **WHEN** `/hf-loop --serial` or `--parallel` opens a child session for a task
- **THEN** the session is created with the implementation agent and the task working directory

### Requirement: Skills registered from packaged content
The plugin SHALL register its skills from content packaged with the package, so that a project gains the skill set without copying skill directories, and every registered skill MUST resolve to exactly one packaged definition.

#### Scenario: Skill is available after registration
- **WHEN** a session requests a skill by its HyperFlow name
- **THEN** the host resolves it to packaged content and the skill is usable without any project-level skill directory

#### Scenario: Skill reference does not resolve
- **WHEN** a registered skill name has no corresponding packaged definition
- **THEN** registration fails with a diagnostic naming the unresolvable skill

### Requirement: Session context injection
On each session context request the plugin SHALL inject the current workflow phase, the active blockers, and the next legal actions, derived from the project's `.hyperflow/` files, and MUST keep the injected context bounded to those facts rather than embedding raw logs or full artifacts.

#### Scenario: Mid-workflow context
- **WHEN** a session starts while the project is in a phase with work in progress
- **THEN** the injected context states the current phase, lists any active blockers, and states the next legal actions

#### Scenario: Blocked project context
- **WHEN** a session starts while the project phase is BLOCKED
- **THEN** the injected context names the blocking reasons and states that no advancing action is legal until they are cleared

### Requirement: Permission assertion before destructive operations
The plugin SHALL require an explicit permission assertion before a destructive operation — file deletion, dependency installation, migration, commit, or edit to security-critical code — and MUST refuse the operation when the assertion is absent or denied.

#### Scenario: Destructive operation without approval
- **WHEN** an operation deletes files, installs a dependency, runs a migration, or commits without a recorded approval for that kind
- **THEN** the plugin refuses the operation, the project is unchanged, and the refusal names the missing approval kind

#### Scenario: Destructive operation with approval
- **WHEN** the same operation is requested after the matching approval kind has been recorded
- **THEN** the operation proceeds and the approval is cited in the result

### Requirement: Deploy is always denied
Deploy-shaped operations SHALL be denied in every phase regardless of approval state, because release produces artifacts and instructions only. The plugin MUST refuse to execute deployment or deployment-configuration commands on the user's behalf.

#### Scenario: Ship attempts a deployment
- **WHEN** any command or tool requests a deploy or deploy-adjacent shell operation, including during the release phase
- **THEN** the plugin denies it, reports that HyperFlow never deploys, and points to the generated release artifacts instead

#### Scenario: Deploy approved out of band
- **WHEN** a deployment request arrives even though every other approval has been recorded
- **THEN** the denial still applies and the refusal is recorded in the audit log

### Requirement: Stable plugin identity
The plugin SHALL expose an identity that does not change between versions, installs, or projects, and diagnostics SHALL report that identity together with the plugin version and the host contract version it targets.

#### Scenario: Doctor reports identity
- **WHEN** the user runs the doctor command
- **THEN** the output includes the stable plugin identity, the installed package version, and the host contract version the plugin targets

#### Scenario: Identity is stable across projects
- **WHEN** the same package version is installed in two different repositories
- **THEN** both report the same plugin identity

### Requirement: Teardown releases resources

When the host unloads or replaces the plugin, the plugin SHALL release every subscription, watcher, timer, and hook it created, and MUST NOT write workflow state during teardown. When setup fails after some registrations have been made, those registrations MUST be released in reverse order before the failure is reported.

#### Scenario: Reload does not duplicate hooks

- **WHEN** the plugin is unloaded and loaded again within one host process
- **THEN** each hook, subscription, and command is registered exactly once

#### Scenario: Teardown leaves state untouched

- **WHEN** the host unloads the plugin
- **THEN** no `.hyperflow/` file is modified and no background work continues

#### Scenario: Failed setup releases what it registered

- **WHEN** setup fails after registering tools, commands, skills, or hooks
- **THEN** every registration made before the failure is disposed in reverse order before the failure is reported, and no surface stays live

### Requirement: Installation records the plugins configuration entry
Installation SHALL record the plugin as a directory entry under the `plugins` configuration key, and SHALL continue to read a legacy `plugin` entry without duplicating the registration.

#### Scenario: Fresh install writes the plugins key
- **WHEN** the plugin is installed into a project with no existing configuration entry
- **THEN** the OpenCode configuration gains one `plugins` entry whose path names the installed plugin directory

#### Scenario: Upgrade from a legacy entry
- **WHEN** the project already carries a legacy `plugin` entry for HyperFlow
- **THEN** the plugin is loaded once, the configuration gains no duplicate entry, and doctor reports a single registration

### Requirement: The registered plugin directory resolves its package

A registered plugin directory SHALL be able to import the implementation package it re-exports. The host loads the directory, not the package, so an entry that cannot resolve `opencode-hyperflow` MUST be treated as an installation failure rather than a registered plugin.

#### Scenario: Entry imports

- **WHEN** the host loads `.opencode/plugins/hyperflow/index.js`
- **THEN** it resolves `opencode-hyperflow`, imports the plugin definition, and registers the tools, commands, skills, and hooks

#### Scenario: Entry cannot resolve

- **WHEN** the package is absent from the project
- **THEN** the install is reported as failed and the user is told to add the dependency, instead of the host silently exposing no hooks

### Requirement: Host minor mismatch is reported

Diagnostics SHALL compare the host SDK range a project declares with the minor the release was audited against, and MUST report a mismatch instead of treating every 2.x range as supported.

#### Scenario: Declared minor matches the audited minor

- **WHEN** diagnostics read a declared `@opencode/plugin` range in the audited minor
- **THEN** the host contract check passes and names the minor

#### Scenario: Declared minor is newer

- **WHEN** diagnostics read a declared range outside the audited minor, such as `^2.4.0`
- **THEN** the check reports a warning naming the declared range and the audited minor, and does not claim the range is supported

### Requirement: Host diagnostics prefer the packaged range

Host diagnostics SHALL judge the host contract from the range the plugin package actually ships. A project-level declaration MUST be reported as a detail and MUST NOT decide the verdict on its own. When the packaged range is unavailable, diagnostics MAY fall back to the project declaration.

#### Scenario: Project declares a different range

- **WHEN** the packaged range is in the audited minor and the project declares an older or newer `@opencode/plugin` dependency
- **THEN** the host check passes on the packaged range and reports the project declaration as a detail rather than failing

#### Scenario: Packaged range is missing

- **WHEN** the packaged range cannot be read
- **THEN** diagnostics fall back to the project declaration and report the source

#### Scenario: Audited minor mismatch in the packaged range

- **WHEN** the packaged range itself is outside the audited minor
- **THEN** the existing mismatch report is produced
