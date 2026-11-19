import { tool } from "@opencode-ai/plugin";
import { ArtifactRepository } from "opencode-hyperflow/dist/core/artifacts/index.js";

export default tool({
  description: "Update selected fields in .hyperflow/state.json while preserving the rest of the validated workflow state.",
  args: {
    targetDir: tool.schema.string().describe("Project directory containing .hyperflow/state.json"),
    phase: tool.schema.enum([
      "EMPTY",
      "INITIALIZED",
      "STACK_UNKNOWN",
      "STACK_SELECTED",
      "PRD_CAPTURED",
      "PRD_ATOMIZED",
      "SPEC_DRAFTED",
      "SPEC_BLOCKED",
      "SPEC_CONFIRMED",
      "PLAN_DRAFTED",
      "PLAN_REJECTED",
      "PLAN_CONFIRMED",
      "TASKS_READY",
      "TEST_STRATEGY_READY",
      "IMPLEMENTING",
      "IMPLEMENTED",
      "VERIFYING",
      "VERIFIED",
      "SHIP_READY",
      "HANDOFF_READY",
      "BLOCKED",
    ]).optional().describe("Workflow phase to set"),
    currentTaskId: tool.schema.string().optional().describe("Current task ID to set, such as TASK-0001"),
    activePlanId: tool.schema.string().optional().describe("Active plan ID to set, such as PLAN-0001"),
    stackStatus: tool.schema.enum(["unknown", "detected", "selected"]).optional().describe("Project stack status to set"),
  },
  async execute(args) {
    const repository = new ArtifactRepository(args.targetDir);
    const state = await repository.readState();

    if (state === null) {
      const output = {
        ok: false,
        phase: null,
        updatedAt: null,
        error: "HyperFlow state is not initialized. Run /hf-init first.",
      };

      return {
        title: "HyperFlow state update failed",
        output: JSON.stringify(output, null, 2),
        metadata: output,
      };
    }

    const updatedAt = new Date().toISOString();
    const updatedState = {
      ...state,
      phase: args.phase ?? state.phase,
      updatedAt,
      activePlanId: args.activePlanId ?? state.activePlanId,
      currentTaskId: args.currentTaskId ?? state.currentTaskId,
      project: {
        name: state.project.name,
        root: state.project.root,
        languages: state.project.languages,
        frameworks: state.project.frameworks,
        packageManager: state.project.packageManager,
        ci: state.project.ci,
        stackStatus: args.stackStatus ?? state.project.stackStatus,
      },
    };
    const saved = await repository.writeState(updatedState);
    const output = {
      ok: true,
      phase: saved.phase,
      updatedAt: saved.updatedAt,
      currentTaskId: saved.currentTaskId,
      activePlanId: saved.activePlanId,
      stackStatus: saved.project.stackStatus,
    };

    return {
      title: "HyperFlow state updated",
      output: JSON.stringify(output, null, 2),
      metadata: output,
    };
  },
});
