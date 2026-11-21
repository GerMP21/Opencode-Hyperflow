import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createContextHook, createToolGuard, isDeployShaped, renderContextBlock, summarizeWorkflow } from "../../src/plugin/hooks.js";
import { createRuntime } from "../../src/plugin/runtime.js";
import { loadSkillDefinitions, packagedSkillsDirectory } from "../../src/plugin/skill-registry.js";
import { hf_request_approval, hf_resolve_approval } from "../../src/tools/approvals.js";

async function project(phase: string | null): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-plugin-"));
  await mkdir(join(root, ".hyperflow"), { recursive: true });
  if (phase !== null) {
    await writeFile(
      join(root, ".hyperflow", "state.json"),
      JSON.stringify({
        version: 1,
        phase,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        project: {
          name: "fixture",
          root: ".",
          languages: ["TypeScript"],
          frameworks: [],
          packageManager: "npm",
          testRunners: ["Vitest"],
          linters: [],
          typecheck: "tsc",
          ci: null,
          stackStatus: "selected",
        },
        activePlanId: null,
        currentTaskId: null,
        approvals: { specsApproved: false, planApproved: false, dependenciesApproved: [], records: [] },
        artifactCounters: { spec: 0, question: 0, decision: 0, plan: 0 },
        gates: {},
        metrics: { tasksCompleted: 0, repairLoops: 0, fuzzRuns: 0, ablationRuns: 0, planVersions: 0 },
      }),
      "utf8",
    );
  }
  return root;
}

describe("skill registry", () => {
  it("loads every packaged skill", async () => {
    const skills = await loadSkillDefinitions();

    expect(skills.length).toBe(37);
    for (const skill of skills) {
      expect(skill.name.length).toBeGreaterThan(0);
      expect(skill.description.length).toBeGreaterThan(0);
      expect(skill.content).toContain(`name: ${skill.name}`);
      expect(skill.path.endsWith("SKILL.md")).toBe(true);
    }
  });

  it("resolves the packaged skills directory from the module", () => {
    expect(packagedSkillsDirectory().endsWith("assets/opencode/skills/")).toBe(true);
  });

  it("reports a skill whose file cannot be read as absent rather than crashing", async () => {
    const empty = await mkdtemp(join(tmpdir(), "hyperflow-empty-skills-"));
    await expect(loadSkillDefinitions(empty)).resolves.toEqual([]);
  });
});

describe("workflow context", () => {
  it("reports an uninitialized project as empty with the next action", async () => {
    const root = await project(null);
    const summary = await summarizeWorkflow(createRuntime(root));

    expect(summary.phase).toBe("EMPTY");
    expect(summary.blockers.length).toBeGreaterThan(0);
    expect(summary.nextActions.join(" ")).toContain("/hf-init");
  });

  it("reports the phase and the next legal action for an initialized project", async () => {
    const root = await project("PRD_ATOMIZED");
    const summary = await summarizeWorkflow(createRuntime(root));

    expect(summary.phase).toBe("PRD_ATOMIZED");
    expect(summary.nextActions.join(" ")).toContain("/hf-clarify");
    expect(summary.rules.join(" ")).toContain("kernel");
  });

  it("bounds the injected context to the phase, the blockers and the next actions", async () => {
    const root = await project("VERIFIED");
    const summary = await summarizeWorkflow(createRuntime(root));
    const block = renderContextBlock(summary);

    expect(block).toContain("Current phase: VERIFIED");
    expect(block).toContain("Active blockers:");
    expect(block).toContain("Next legal actions:");
    expect(block).toContain("/hf-ship");
    expect(block.length).toBeLessThan(2000);
  });

  it("carries no raw artifact content in the injected block", async () => {
    const root = await project("SPEC_CONFIRMED");
    const marker = "UNIQUE-SPEC-BODY-7f3a";
    await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
    await writeFile(join(root, ".hyperflow", "specs", "SPEC-0001.md"), `---\nid: SPEC-0001\n---\n${marker}\n`, "utf8");
    await writeFile(join(root, ".hyperflow", "prd-source.md"), `# PRD\n${marker}\n`, "utf8");

    const block = renderContextBlock(await summarizeWorkflow(createRuntime(root)));

    expect(block).toContain("Current phase: SPEC_CONFIRMED");
    expect(block).not.toContain(marker);
  });

  it("injects the context into the session system parts", async () => {
    const root = await project("TASKS_READY");
    const input: { system: Array<{ type: "text"; text: string }> } = { system: [] };

    await createContextHook(createRuntime(root))(input);

    expect(input.system.length).toBe(1);
    expect(input.system[0]?.text).toContain("TASKS_READY");
  });
});

describe("deploy guard", () => {
  it("recognises deploy-shaped commands", () => {
    expect(isDeployShaped("kubectl apply -f k8s/")).toBe(true);
    expect(isDeployShaped("npm publish")).toBe(true);
    expect(isDeployShaped("docker push registry/app")).toBe(true);
    expect(isDeployShaped("npm test")).toBe(false);
    expect(isDeployShaped("git status")).toBe(false);
  });

  it("refuses a deploy-shaped command", async () => {
    const guard = createToolGuard();

    await expect(guard({ tool: "bash", input: { command: "kubectl apply -f k8s/" } })).rejects.toThrow(/does not deploy/i);
  });

  it("allows an ordinary command", async () => {
    const guard = createToolGuard();

    await expect(guard({ tool: "bash", input: { command: "npm test" } })).resolves.toBeUndefined();
  });

  it("enforces the phase permission table on host edit tools", async () => {
    // 5.7: the table is not only evaluated in tests, it is what the guard applies.
    const planning = await project("PLAN_CONFIRMED");
    const guard = createToolGuard(createRuntime(planning));

    await expect(guard({ tool: "edit", input: { filePath: "src/index.ts" } })).rejects.toThrow(/Phase: PLANNING[\s\S]*Target: src\/index.ts/);
    await expect(guard({ tool: "read", input: { filePath: "src/index.ts" } })).resolves.toBeUndefined();
  });

  it("refuses a delete during implementation until a grant scoped to that path exists", async () => {
    const root = await project("IMPLEMENTING");
    const guard = createToolGuard(createRuntime(root));
    const call = { tool: "bash", input: { command: "git rm src/old.ts", filePath: "src/old.ts" } };

    await expect(guard(call)).rejects.toThrow(/delete-files/);
    const request = await hf_request_approval({ targetDir: root, kind: "delete-files", resources: ["src/old.ts"] });
    await hf_resolve_approval({ targetDir: root, approvalId: request.approval?.id ?? "", decision: "approved" });

    await expect(guard(call)).resolves.toBeUndefined();
    await expect(guard({ ...call, input: { command: "git rm src/keep.ts", filePath: "src/keep.ts" } })).rejects.toThrow(/delete-files/);
  });

  it("ignores a tool input that carries no command", async () => {
    const guard = createToolGuard();

    await expect(guard({ tool: "read", input: { filePath: "/tmp/x" } })).resolves.toBeUndefined();
  });
});
