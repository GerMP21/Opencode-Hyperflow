// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { ArtifactRepository } from "opencode-hyperflow/dist/core/artifacts/index.js";

export default tool({
  description: "Read the current HyperFlow workflow state from .hyperflow/state.json.",
  args: {
    targetDir: tool.schema.string().describe("Project directory containing .hyperflow/state.json"),
  },
  async execute(args) {
    const repository = new ArtifactRepository(args.targetDir);
    const state = await repository.readState();

    return {
      title: "HyperFlow state",
      output: JSON.stringify(state, null, 2),
      metadata: state === null ? { state: null } : state,
    };
  },
});
