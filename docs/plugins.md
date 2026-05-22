# OpenCode HyperFlow Plugins

## What Are Plugins?

In OpenCode, a **plugin** is a JavaScript or TypeScript module that hooks into the OpenCode runtime lifecycle. Plugins can intercept tool execution, modify shell environments, log events, register custom tools, and react to session changes. They are the most powerful extension point in OpenCode because they run actual code, not just prompts or instructions.

HyperFlow uses plugins to enforce safety boundaries, log workflow activity, inject environment variables, and coordinate between the deterministic tool layer and the LLM orchestration layer. Without plugins, HyperFlow would be a collection of disconnected commands and tools. With plugins, it becomes an integrated workflow system that can guard against dangerous operations, track state transitions, and optimize context usage behind the scenes.

## Why Plugins Matter for HyperFlow

HyperFlow's philosophy is safety-first, structured, and observable. Plugins make that philosophy concrete:

- **Safety**: The main plugin intercepts destructive bash commands and requires human approval before they execute.
- **Observability**: Every HyperFlow command and tool execution is logged, creating an audit trail.
- **Environment**: The plugin ensures subprocesses know where the HyperFlow root is and can find project-local binaries.
- **Extensibility**: Scaffolded plugin modules provide hooks for future features like checkpointing, telemetry, and phase-aware permissions without requiring core OpenCode changes.

Plugins matter because they bridge the gap between the LLM's reasoning and the real world of file systems, shells, and production deployments. The LLM proposes actions. Plugins can pause, log, modify, or block those actions.

---

## How the Plugin System Works

### Registration

Plugins are registered in your project's `opencode.json` file under the `plugin` array:

```json
{
  "plugin": ["opencode-hyperflow"]
}
```

When you run `npx opencode-hyperflow install`, the installer adds this entry automatically. It also creates `.opencode/package.json` with the plugin dependency and copies the plugin modules into `.opencode/plugins/`.

### Loading

When OpenCode starts, it reads `opencode.json`, resolves each plugin name to a module, and loads it. A plugin is a function that receives a context object and returns a hooks object. The context object contains:

- `project`: The current project metadata.
- `client`: The OpenCode client for logging and API calls.
- `$`: The Bun shell instance for running commands.
- `directory`: The current working directory.
- `worktree`: The project root worktree path.

### Hooks

The returned hooks object maps event names to handler functions. OpenCode calls these handlers at specific points in its lifecycle. The main hook types are:

- `tool.execute.before`: Fires before any tool runs. Can inspect the tool name and arguments, and can set `output.requiresApproval = true` to block execution pending human confirmation.
- `tool.execute.after`: Fires after any tool completes. Receives the input arguments and the output result. Useful for logging, metrics, and side effects.
- `command.executed`: Fires when a slash command is executed. Receives the command string.
- `shell.env`: Fires when the shell environment is being prepared. Can inject or modify environment variables for subprocesses.
- `session.compacted`: Fires when the conversation session is compacted to save context space.

Plugins can also register custom tools via a `tool` property on the returned object. Tools registered through a plugin take precedence over built-in tools with the same name.

### Execution Order

If multiple plugins are registered, OpenCode loads them in the order listed in `opencode.json`. Hooks from multiple plugins run in sequence. A plugin can observe the effects of prior plugins but should not assume a specific order unless the project controls the `plugin` array explicitly.

---

## The Main Plugin: hyperflow.ts

The primary plugin file is `hyperflow.ts`. It is the only fully implemented plugin in the HyperFlow suite. The other six modules are scaffolded for future development. Understanding `hyperflow.ts` is essential because it contains the safety and logging logic that protects your project.

### Plugin Initialization

When OpenCode loads the plugin, it executes the exported plugin function. The function immediately logs an initialization message to the OpenCode app log, recording the project name and worktree. This ensures there is always a record that HyperFlow was active in the session.

### Hook: tool.execute.before

This is the most important hook in HyperFlow. It runs before every tool invocation and acts as a safety gate.

**Approval gate for deployment commands**: If the tool is `bash` and the command contains "deploy" or contains both "push" and "production", the plugin sets `output.requiresApproval = true`. This means OpenCode will pause and ask the user for explicit confirmation before running the command. No deployment happens by accident.

**Approval gate for destructive git operations**: If the bash command contains "git reset --hard" or "git clean", the plugin also requires approval. These commands can destroy uncommitted work. HyperFlow refuses to let them run silently.

**Approval gate for global package installation**: If the command matches `npm install`, `yarn add`, or `pnpm add` and includes `--global`, approval is required. Global installs affect the entire system and should not happen without consent.

**Tool usage logging**: Regardless of whether approval is required, every tool execution is logged at the debug level. This creates a complete audit trail of what tools were invoked during the session.

### Hook: tool.execute.after

This hook runs after every tool completes. It specifically watches for HyperFlow tools, identified by the `hf_` prefix. When a HyperFlow tool finishes, the plugin logs the tool name and whether it succeeded. This is how HyperFlow builds its workflow telemetry. The log entries use the service name "hyperflow" so they can be filtered and aggregated.

### Hook: command.executed

This hook fires whenever the user runs a slash command. It watches for commands starting with `/hf-`, which are HyperFlow commands. Each HyperFlow command execution is logged at the info level with the command string. This lets you see not just what tools were used, but what high-level workflow steps the user initiated.

### Hook: shell.env

This hook modifies the environment variables available to shell subprocesses. It sets `HYPERFLOW_ROOT` to the current worktree path, so any script or tool that needs to know where the HyperFlow state lives can find it. It also prepends the project's local `node_modules/.bin` directory to the `PATH`, ensuring that locally installed binaries like `vitest`, `tsc`, or `eslint` are found before global versions.

### Hook: session.compacted

When OpenCode compacts a session to free up context space, this hook logs a debug message. While it does not currently take further action, the hook exists so that future versions of HyperFlow can trigger handoff document updates or checkpoint creation automatically when compaction occurs.

### Why These Hooks Matter Together

The combination of `tool.execute.before` and `tool.execute.after` creates a sandwich around every tool call. Before execution, dangerous commands are flagged. After execution, HyperFlow-specific tools are recorded. The `command.executed` hook adds a higher-level narrative layer. The `shell.env` hook ensures the environment is correct. Together, they make HyperFlow safe, observable, and consistent.

---

## The Scaffolded Plugin Modules

HyperFlow ships with six additional plugin modules that are currently scaffolded. They contain hook definitions and comments describing their intended purpose, but their handlers are empty or minimal. These modules represent the roadmap for deeper plugin integration in future releases.

### hyperflow-core.ts

**Designed for**: Workflow state machine orchestration.

This module is intended to become the central state machine for HyperFlow phases. Its hooks include `workflow:start`, `workflow:end`, and `phase:change`. In a future implementation, these hooks would:

- Validate that a phase transition is legal before allowing it.
- Update `.hyperflow/state.json` atomically when phases change.
- Trigger side effects like creating verification directories or generating handoff documents when the workflow ends.
- Enforce that certain gates are passed before a phase can advance.

Today, the module exports a minimal object with empty hook functions. It serves as a placeholder and a declaration of intent.

### hyperflow-router.ts

**Designed for**: Command-to-agent routing.

This module is intended to intelligently route slash commands to the most appropriate agent. Its hooks include `command:register`, `command:route`, and `command:complete`. In a future implementation, these hooks would:

- Inspect the command string and the current workflow phase.
- Override the default agent selection if a specialized agent is better suited.
- Log routing decisions for debugging.
- Post-process command results before they reach the user.

For example, `/hf-implement` might always route to @build-engineer, but `/hf-verify` might route to @review-sentinel or @security-auditor depending on what gates failed in the previous run.

### hyperflow-context.ts

**Designed for**: Token-efficient context pack generation.

This module is intended to automate the work that the `context-budgeter` skill does manually. Its hooks include `context:load`, `context:save`, and `context:compact`. In a future implementation, these hooks would:

- Intercept context loading and inject only the relevant specs, plans, and decisions.
- Save compacted context snapshots to disk for later reuse.
- Automatically compact context when token usage crosses a threshold, preserving the most important files and summaries.

This would reduce the burden on agents to manually load skills and build context packs. The plugin would do it transparently.

### hyperflow-permissions.ts

**Designed for**: Phase-aware permission policy.

This module is intended to extend the basic approval gates in `hyperflow.ts` with a full permission matrix based on workflow phase. Its hooks include `permission:check`, `safety:boundary`, and `action:approve`. In a future implementation, these hooks would:

- Define which tools are allowed in which phases. For example, `hf_write_plan` might be allowed in PLAN_DRAFTED but not in IMPLEMENTED.
- Apply stricter approval requirements for destructive actions late in the workflow.
- Maintain a permission audit log separate from the general tool usage log.

This would make HyperFlow's safety model more granular than the current all-or-nothing bash approval gates.

### hyperflow-checkpoints.ts

**Designed for**: Human approval gates and state snapshots.

This module is intended to implement checkpointing, where the workflow state is snapshotted at key milestones and can be restored if something goes wrong. Its hooks include `checkpoint:create`, `checkpoint:restore`, and `checkpoint:list`. In a future implementation, these hooks would:

- Create a checkpoint before every phase transition.
- Save the current `.hyperflow/` directory state, git commit hash, and relevant file hashes.
- Allow the user to list checkpoints and restore to a previous state.
- Integrate with the approval system so that restoring a checkpoint requires explicit confirmation.

This would make HyperFlow safer for long-running workflows where many files change across multiple phases.

### hyperflow-telemetry.ts

**Designed for**: Workflow performance metrics.

This module is intended to collect and report metrics about the HyperFlow workflow itself. Its hooks include `telemetry:track`, `telemetry:report`, and `metric:record`. In a future implementation, these hooks would:

- Track how long each phase takes.
- Count tool invocations per phase.
- Measure repair attempt frequency and success rates.
- Report quality gate scores over time.
- Export metrics to a file or external service for dashboarding.

This would give teams visibility into their development velocity, test flakiness, and quality trends.

---

## How Plugins Get Installed

Plugins are installed as part of the HyperFlow installation process. When you run:

```bash
npx opencode-hyperflow install
```

The installer performs the following steps related to plugins:

1. **Copies plugin modules**: All seven plugin files are copied from the npm package into `.opencode/plugins/` in your project.
2. **Adds managed markers**: Each installed file includes a header comment marking it as `hyperflow-managed version=1`. This marker tells the installer which files it owns and can update safely.
3. **Creates package.json**: A `.opencode/package.json` is created with the `opencode-hyperflow` plugin dependency, ensuring OpenCode can resolve the plugin at runtime.
4. **Registers in opencode.json**: The installer adds `"opencode-hyperflow"` to the `plugin` array in your project's `opencode.json`.

### Global Installation

If you run:

```bash
npx opencode-hyperflow install --global
```

The plugin is installed into your global OpenCode configuration. Every new project you create will have HyperFlow available without running install again. The global `opencode.json` is updated with the plugin entry.

### Conflict Policy

If a plugin file already exists and was modified by the user (no `hyperflow-managed` marker, or the marker was removed), the installer skips it by default. You can force overwrite with:

```bash
npx opencode-hyperflow install --force
```

This is useful when updating to a new version of HyperFlow. The force flag overwrites all managed files, including plugins, while preserving user-modified files.

### Uninstallation

To remove HyperFlow plugins:

```bash
npx opencode-hyperflow uninstall
```

This removes the plugin entry from `opencode.json`, deletes the `.opencode/plugins/` directory, and cleans up `.opencode/package.json`. It does not delete `.hyperflow/` state or artifacts unless you pass additional flags.

---

## Plugin Registration in opencode.json

The `opencode.json` file is the central configuration for OpenCode. It tells OpenCode which agents, commands, skills, tools, and plugins are available in the project.

After HyperFlow installation, your `opencode.json` will contain an entry like this:

```json
{
  "plugin": ["opencode-hyperflow"]
}
```

If you have other plugins, they appear in the same array:

```json
{
  "plugin": ["opencode-hyperflow", "some-other-plugin"]
}
```

OpenCode resolves each plugin name by looking for a matching package in `.opencode/package.json` dependencies, then in global OpenCode configuration, then in the npm registry. The plugin module must export a default function that conforms to the OpenCode `Plugin` type.

### Plugin Precedence

Tools registered via a plugin take precedence over built-in tools with the same name. This means HyperFlow can override OpenCode defaults if needed. For example, if HyperFlow registered a custom `read` tool, it would be used instead of OpenCode's built-in `read` tool. HyperFlow does not currently override built-in tools, but the capability exists for future extensibility.

### Verification

You can verify that plugins are loaded correctly by running:

```bash
npx opencode-hyperflow doctor
```

The doctor command checks that:
- `opencode.json` contains the `opencode-hyperflow` plugin entry.
- `.opencode/plugins/hyperflow.ts` exists and is readable.
- All seven plugin modules are present.
- The plugin dependency is resolvable.

If any check fails, the doctor reports the issue and suggests a fix, usually re-running `npx opencode-hyperflow install`.

---

## How to Write a Custom Plugin for HyperFlow

If you want to extend HyperFlow with your own plugin, you can write a custom OpenCode plugin and register it alongside `opencode-hyperflow`.

### Step 1: Create the Plugin File

Create a TypeScript file in `.opencode/plugins/`:

```bash
touch .opencode/plugins/my-hyperflow-extension.ts
```

### Step 2: Implement the Plugin

A minimal plugin looks like this:

```typescript
import type { Plugin } from "@opencode-ai/plugin";

export const MyHyperFlowExtension: Plugin = async ({ project, client, $, worktree }) => {
  return {
    "tool.execute.before": async (input, output) => {
      // Your logic here
      if (input.tool === "bash") {
        const command = input.args.command?.toLowerCase() || "";
        if (command.includes("rm -rf")) {
          output.requiresApproval = true;
        }
      }
    },

    "tool.execute.after": async (input, output) => {
      await client.app.log({
        body: {
          service: "my-extension",
          message: `Tool ${input.tool} completed with success=${output.success}`,
        },
      });
    },
  };
};

export default MyHyperFlowExtension;
```

### Step 3: Register the Plugin

Add your plugin to `opencode.json`. If it is a local file, use a relative path or ensure it is resolvable as a module:

```json
{
  "plugin": ["opencode-hyperflow", "./.opencode/plugins/my-hyperflow-extension.ts"]
}
```

The exact registration syntax depends on OpenCode's plugin resolution rules. Consult the OpenCode documentation for the latest format.

### Step 4: Test the Plugin

Start OpenCode and run a command that should trigger your hook. Check the logs to confirm your plugin is active:

```bash
opencode
```

Inside OpenCode, run a bash command that matches your approval gate logic. You should see an approval prompt.

### Best Practices for Custom Plugins

- **Keep hooks fast**: Plugin hooks run on every tool call. Slow hooks degrade the user experience.
- **Log responsibly**: Use the `client.app.log` API for structured logging. Avoid console.log, which may not be captured by OpenCode.
- **Be selective with approval gates**: Requiring approval for too many commands creates alert fatigue. Reserve approval for truly destructive or irreversible operations.
- **Do not duplicate HyperFlow logic**: If HyperFlow already guards a command, your plugin should not guard it again unless you want stricter rules.
- **Handle errors gracefully**: If your hook throws an exception, it may break the tool execution chain. Wrap logic in try/catch and log errors rather than crashing.
- **Respect the worktree**: Use the `worktree` context value to locate project files. Do not assume the current working directory is the project root.
- **Version your plugin**: If you distribute your plugin as an npm package, follow semantic versioning so users know when breaking changes occur.

### Example: A Custom Plugin That Tags Jira Tickets

Here is a more complete example. Imagine you want a plugin that automatically comments on a Jira ticket when a HyperFlow task is completed.

```typescript
import type { Plugin } from "@opencode-ai/plugin";

export const JiraHyperFlowPlugin: Plugin = async ({ client, worktree }) => {
  return {
    "tool.execute.after": async (input, output) => {
      if (input.tool === "hf_write_tasks" && output.success) {
        const jiraKey = process.env.JIRA_TICKET_KEY;
        if (jiraKey) {
          await client.app.log({
            body: {
              service: "jira-hyperflow",
              message: `Tasks written for Jira ticket ${jiraKey}`,
              worktree,
            },
          });
          // In a real implementation, call the Jira REST API here
        }
      }
    },
  };
};

export default JiraHyperFlowPlugin;
```

This plugin watches for the `hf_write_tasks` tool, checks if a Jira ticket key is configured, and logs the association. A production version would make an HTTP request to Jira's API to add a comment.

---

## Plugin Architecture Summary

HyperFlow's plugin architecture follows a simple but powerful pattern:

1. **One main plugin** (`hyperflow.ts`) implements the critical safety and logging hooks that make HyperFlow trustworthy.
2. **Six scaffolded modules** declare the hooks for future features: state machine routing, context optimization, permission policies, checkpointing, and telemetry.
3. **Registration is declarative**: a single entry in `opencode.json` enables the entire plugin suite.
4. **Installation is automated**: one command copies, registers, and verifies everything.
5. **Extension is open**: anyone can write a custom plugin that hooks into the same events and complements HyperFlow's behavior.

Plugins are not optional extras in HyperFlow. They are the enforcement layer that turns workflow guidelines into runtime guarantees. The LLM proposes. The tools execute. The plugins guard.

---

*This document covers the 7 plugin modules shipped with OpenCode HyperFlow v0.1.0. The main plugin is fully implemented. Scaffolded modules represent the development roadmap and may be activated in future releases.*
