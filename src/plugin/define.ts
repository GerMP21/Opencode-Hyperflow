import { Plugin } from "@opencode/plugin";

import { dispatchCommandBody, loadCommandBodies } from "./command-bodies.js";
import { buildCommandRegistry, renderCommandBlockers, runCommandEntry } from "./command-registry.js";
import { createContextHook, createToolGuard } from "./hooks.js";
import { createRuntime } from "./runtime.js";
import { addSkillsToEditor, loadSkillDefinitions } from "./skill-registry.js";
import { buildToolRegistry, TOOL_NAMESPACE, TOOL_NAMESPACE_DESCRIPTION } from "./tool-registry.js";

/**
 * The HyperFlow plugin entry point.
 *
 * On load the plugin registers its tools, its commands, its skills and its
 * session hooks. A command runs its kernel preflight and deterministic module
 * first, and only then switches to its agent with the packaged prompt body.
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
    const disposers: Array<() => Promise<void>> = [];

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

    const commands = buildCommandRegistry();
    const commandBodies = await loadCommandBodies();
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
            });
            if (!outcome.ok) {
              throw new Error(renderCommandBlockers(outcome));
            }
            // Preflight and the deterministic module passed: hand the command
            // to its agent with the packaged prompt body.
            await dispatchCommandBody(context.session, commandBodies, outcome, {
              sessionID: input.sessionID,
              text: input.prompt.text,
            });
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

    const contextHook = await context.session.hook("context", createContextHook(runtime));
    disposers.push(async () => {
      await contextHook.dispose();
    });

    const toolGuard = await context.tool.hook("execute.before", createToolGuard(runtime));
    disposers.push(async () => {
      await toolGuard.dispose();
    });

    return async () => {
      for (const dispose of disposers.reverse()) {
        await dispose();
      }
    };
  },
});

export { createRuntime } from "./runtime.js";
export { buildCommandRegistry, commandModuleExports, findCommandEntry, preflightCommand, runCommandEntry } from "./command-registry.js";
export type { CommandContext, CommandEntry, CommandModuleKey, CommandOutcome } from "./command-registry.js";
export { buildToolRegistry, findToolEntry } from "./tool-registry.js";
export type { ToolEntry, ToolExecutionContext } from "./tool-registry.js";
export { loadSkillDefinitions, packagedSkillsDirectory } from "./skill-registry.js";
export type { SkillDefinition } from "./skill-registry.js";
export { createContextHook, createToolGuard, summarizeWorkflow } from "./hooks.js";
