import { Plugin } from "@opencode/plugin";

import { buildCommandRegistryWithPrompts, renderCommandBlockers, runCommandEntry, type CommandSessionDriver } from "./command-registry.js";
import { detectBrowserAutomation } from "../core/browser-automation.js";
import { createContextHook, createToolGuard } from "./hooks.js";
import { createRuntime } from "./runtime.js";
import { addSkillsToEditor, loadSkillDefinitions } from "./skill-registry.js";
import { buildToolRegistry, TOOL_NAMESPACE, TOOL_NAMESPACE_DESCRIPTION } from "./tool-registry.js";

/**
 * The HyperFlow plugin entry point.
 *
 * On load the plugin registers its tools, its skills and its session hooks.
 * On unload it releases every registration, so reloading the plugin never
 * leaves a duplicate tool, skill or hook behind.
 *
 * Everything here is host-aware; everything the plugin calls is host-free.
 */

export const HyperFlowPlugin = Plugin.define({
  id: "hyperflow",
  async setup(context) {
    const runtime = createRuntime(context.location.directory);
    const registry = buildToolRegistry();
    const skills = await loadSkillDefinitions();
    // Browser automation is passed through, never installed or rewritten: the
    // host already owns the MCP servers, and the project decides the stack.
    const browserAutomation = await detectBrowserAutomation(runtime.root, context.mcp ?? null).catch(() => null);
    const disposers: Array<() => Promise<void>> = [];

    try {
      const toolRegistration = await context.tool.transform((editor) => {
        editor.namespace({ name: TOOL_NAMESPACE, description: TOOL_NAMESPACE_DESCRIPTION });
        for (const tool of registry) {
          editor.add({
            name: tool.name,
            description: tool.description,
            input: tool.args,
            execute: async (input, toolContext) => {
              const result = await tool.run(input, {
                root: runtime.root,
                signal: toolContext.signal,
              });
              return { content: JSON.stringify(result, null, 2) };
            },
          });
        }
      });
      disposers.push(async () => {
        await toolRegistration.dispose();
      });

      const commands = await buildCommandRegistryWithPrompts();
      // The host's session API, narrowed to what a command may drive: a child
      // session bound to a working directory, one prompt, and a wait.
      const sessions: CommandSessionDriver = {
        open: async ({ directory, title, prompt, agent }) => {
          const session = await context.session.create({ title, location: { directory }, agent });
          await context.session.prompt({ sessionID: session.id, text: prompt });
          return session.id;
        },
        wait: async (sessionID) => {
          await context.session.wait({ sessionID });
        },
        // The host owns permission prompts. Reading them lets a stopped worker be
        // reported as waiting for the user instead of as an unexplained failure.
        pendingApprovals: async (sessionID) => {
          const requests = await context.permission.list({ sessionID });
          return requests.map((request) => ({ id: request.id, action: request.action, resources: request.resources }));
        },
      };
      const commandRegistration = await context.command.transform((editor) => {
        for (const command of commands) {
          editor.add({
            name: command.name,
            description: command.description,
            execute: async (input) => {
              const outcome = await runCommandEntry(command, {
                root: runtime.root,
                prompt: input.prompt.text,
                sessionID: input.sessionID,
                sessions,
              });
              if (!outcome.ok) {
                throw new Error(renderCommandBlockers(outcome));
              }
              if (command.agent === null) {
                throw new Error(`/${command.name} has no owning agent; registration is incomplete.`);
              }
              // Preflight passed. The deterministic module has run; switch the
              // session to the owning agent before the model sees the body.
              await context.session.switchAgent({ sessionID: input.sessionID, agent: command.agent });
              // The host's command API has no prompt/template field in 2.3.x:
              // a command is a name, a description and an execute callback. The
              // closest equivalent is to deliver the packaged prompt body to the
              // session ourselves, after preflight has passed and only then.
              if (command.promptBody !== undefined) {
                const request = input.prompt.text.trim();
                const text = request === "" ? command.promptBody : `${command.promptBody}\n\nUser request: ${request}`;
                await context.session.prompt({ sessionID: input.sessionID, text });
              }
            },
          });
        }
      });
      disposers.push(async () => {
        await commandRegistration.dispose();
      });

      const skillRegistration = await context.skill.transform((editor) => {
        addSkillsToEditor(editor, skills);
      });
      disposers.push(async () => {
        await skillRegistration.dispose();
      });

      const contextHook = await context.session.hook("context", createContextHook(runtime, {
        browserAutomation: browserAutomation === null ? null : `${browserAutomation.available ? "available" : "unavailable"} — ${browserAutomation.reason}`
      }));
      disposers.push(async () => {
        await contextHook.dispose();
      });

      const toolGuard = await context.tool.hook("execute.before", createToolGuard(runtime));
      disposers.push(async () => {
        await toolGuard.dispose();
      });
    } catch (error) {
      for (const dispose of disposers.reverse()) {
        await dispose();
      }
      throw error;
    }

    return async () => {
      for (const dispose of disposers.reverse()) {
        await dispose();
      }
    };
  },
});

export { createRuntime } from "./runtime.js";
export { buildCommandRegistry, buildCommandRegistryWithPrompts, commandModuleExports, findCommandEntry, loadCommandPromptBodies, packagedCommandsDirectory, preflightCommand, runCommandEntry } from "./command-registry.js";
export type { CommandContext, CommandEntry, CommandModuleKey, CommandOutcome, CommandPromptBody } from "./command-registry.js";
export { buildToolRegistry, findToolEntry } from "./tool-registry.js";
export type { ToolEntry, ToolExecutionContext } from "./tool-registry.js";
export { loadSkillDefinitions, packagedSkillsDirectory } from "./skill-registry.js";
export type { SkillDefinition } from "./skill-registry.js";
export { createContextHook, createToolGuard, summarizeWorkflow } from "./hooks.js";
