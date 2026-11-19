// hyperflow-managed version=1
import { basename, resolve } from "node:path";

import { tool } from "@opencode-ai/plugin";
import { ArtifactRepository } from "opencode-hyperflow/dist/core/artifacts/index.js";
import type { State } from "opencode-hyperflow/dist/core/schemas/index.js";

export default tool({
  description: "Record user-provided project stack information in .hyperflow/state.json when automatic stack detection fails.",
  args: {
    targetDir: tool.schema.string().describe("Project directory containing .hyperflow/state.json"),
    language: tool.schema.string().describe("Primary project language"),
    backendFramework: tool.schema.string().optional().describe("Backend framework, if any"),
    frontendFramework: tool.schema.string().optional().describe("Frontend framework, if any"),
    runtime: tool.schema.string().describe("Primary runtime or platform"),
    packageManager: tool.schema.string().describe("Package manager or build tool"),
    database: tool.schema.string().optional().describe("Database, if any"),
    apiStyle: tool.schema.string().optional().describe("API style, such as REST, GraphQL, RPC, or none"),
    deploymentTarget: tool.schema.string().optional().describe("Deployment target, if known"),
    testingPreference: tool.schema.string().optional().describe("Preferred test runner or testing approach"),
  },
  async execute(args) {
    const root = resolve(args.targetDir);
    const repository = new ArtifactRepository(root);
    const existingState = await repository.readState();
    const now = new Date().toISOString();
    const frameworks = [args.backendFramework, args.frontendFramework].filter((value): value is string => Boolean(value));
    const stack = {
      language: args.language,
      backendFramework: args.backendFramework ?? null,
      frontendFramework: args.frontendFramework ?? null,
      runtime: args.runtime,
      packageManager: args.packageManager,
      database: args.database ?? null,
      apiStyle: args.apiStyle ?? null,
      deploymentTarget: args.deploymentTarget ?? null,
      testingPreference: args.testingPreference ?? null,
    };
    const state: State = {
      version: existingState?.version ?? 1,
      phase: existingState?.phase ?? "STACK_SELECTED",
      createdAt: existingState?.createdAt ?? now,
      updatedAt: now,
      project: {
        name: existingState?.project.name ?? basename(root),
        root,
        languages: [args.language],
        frameworks,
        packageManager: args.packageManager,
        ci: existingState?.project.ci ?? null,
        stackStatus: "selected",
      },
      activePlanId: existingState?.activePlanId ?? null,
      currentTaskId: existingState?.currentTaskId ?? null,
      approvals: existingState?.approvals ?? {
        specsApproved: false,
        planApproved: false,
        dependenciesApproved: [],
        records: [],
      },
      artifactCounters: existingState?.artifactCounters ?? {
        spec: 0,
        question: 0,
        decision: 0,
        plan: 0,
      },
      gates: existingState?.gates ?? {},
      metrics: existingState?.metrics ?? {
        tasksCompleted: 0,
        repairLoops: 0,
        fuzzRuns: 0,
        ablationRuns: 0,
        planVersions: 0,
      },
    };

    const saved = await repository.writeState(state);
    const output = {
      ok: true,
      phase: saved.phase,
      stackStatus: saved.project.stackStatus,
      saved: stack,
    };

    return {
      title: "HyperFlow stack saved",
      output: JSON.stringify(output, null, 2),
      metadata: output,
    };
  },
});
