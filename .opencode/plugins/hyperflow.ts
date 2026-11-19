// hyperflow-managed version=1
import type { Plugin } from "@opencode-ai/plugin";

/**
 * HyperFlow Plugin for OpenCode
 * 
 * This plugin integrates HyperFlow workflow automation into OpenCode.
 * It provides tools, commands, agents, and skills for structured development.
 */
export const HyperFlowPlugin: Plugin = async ({ project, client, $, directory, worktree }) => {
  // Log plugin initialization
  await client.app.log({
    body: {
      service: "hyperflow",
      level: "info",
      message: "HyperFlow plugin initialized",
      project: project?.name || "unknown",
      worktree,
    },
  });

  return {
    // Hook: Before any tool executes - for approval gates
    "tool.execute.before": async (input, output) => {
      // Require approval for destructive operations
      if (input.tool === "bash") {
        const command = input.args.command?.toLowerCase() || "";
        
        // Require approval for deployment commands
        if (command.includes("deploy") || command.includes("push") && command.includes("production")) {
          output.requiresApproval = true;
        }
        
        // Require approval for destructive git operations
        if (command.includes("git reset --hard") || command.includes("git clean")) {
          output.requiresApproval = true;
        }
        
        // Require approval for package installation
        if (command.match(/npm install|yarn add|pnpm add/) && command.includes("--global")) {
          output.requiresApproval = true;
        }
      }
      
      // Log tool usage for audit
      await client.app.log({
        body: {
          service: "hyperflow",
          level: "debug",
          message: `Tool executing: ${input.tool}`,
          tool: input.tool,
        },
      });
    },

    // Hook: After tool execution - for logging and state tracking
    "tool.execute.after": async (input, output) => {
      // Log HyperFlow tool usage
      if (input.tool.startsWith("hf_")) {
        await client.app.log({
          body: {
            service: "hyperflow",
            level: "info",
            message: `HyperFlow tool executed: ${input.tool}`,
            tool: input.tool,
            success: output.success,
          },
        });
      }
    },

    // Hook: When command is executed
    "command.executed": async ({ command }) => {
      // Log HyperFlow command usage
      if (command.startsWith("/hf-")) {
        await client.app.log({
          body: {
            service: "hyperflow",
            level: "info",
            message: `HyperFlow command executed: ${command}`,
            command,
          },
        });
      }
    },

    // Hook: Shell environment setup
    "shell.env": async (input, output) => {
      // Set HYPERFLOW_ROOT for subprocesses
      output.env.HYPERFLOW_ROOT = worktree;
      
      // Add project-specific PATH if needed
      output.env.PATH = `${worktree}/node_modules/.bin:${output.env.PATH || ""}`;
    },

    // Hook: Session compaction
    "session.compacted": async () => {
      // Log compaction event
      await client.app.log({
        body: {
          service: "hyperflow",
          level: "debug",
          message: "Session compacted",
        },
      });
    },
  };
};

export default HyperFlowPlugin;
