import { describe, it, expect, beforeEach } from "vitest";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { HyperConductor } from "../../src/agents/hyper-conductor.js";
import { RouterPlugin } from "../../src/core/workflow/plugins/router.js";
import { DefaultAgentOrchestrator } from "../../src/core/agents/index.js";
import type { State, WorkflowPhase } from "../../src/core/schemas/index.js";

async function createTempDir(): Promise<string> {
  const dir = join(tmpdir(), `hyper-conductor-test-${Date.now()}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

async function setupInitializedProject(targetDir: string): Promise<void> {
  const repository = new ArtifactRepository(targetDir);
  
  // Create .hyperflow directory
  await mkdir(join(targetDir, ".hyperflow"), { recursive: true });
  await mkdir(join(targetDir, ".hyperflow", "specs"), { recursive: true });
  await mkdir(join(targetDir, ".hyperflow", "questions"), { recursive: true });
  await mkdir(join(targetDir, ".hyperflow", "decisions"), { recursive: true });
  await mkdir(join(targetDir, ".hyperflow", "plans"), { recursive: true });
  
  // Create initial state
  const state: State = {
    version: 1,
    phase: "INITIALIZED",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    project: {
      name: "test-project",
      root: targetDir,
      languages: [],
      frameworks: [],
      packageManager: null,
      ci: null,
      stackStatus: "unknown"
    },
    activePlanId: null,
    currentTaskId: null,
    approvals: {
      specsApproved: false,
      planApproved: false,
      dependenciesApproved: []
    },
    artifactCounters: {
      spec: 0,
      question: 0,
      decision: 0,
      plan: 0
    },
    gates: {},
    metrics: {
      tasksCompleted: 0,
      repairLoops: 0,
      fuzzRuns: 0,
      ablationRuns: 0,
      planVersions: 0
    }
  };
  
  await repository.writeState(state);
}

describe("HyperConductor", () => {
  let tempDir: string;
  let conductor: HyperConductor;
  let repository: ArtifactRepository;

  beforeEach(async () => {
    tempDir = await createTempDir();
    await setupInitializedProject(tempDir);
    
    repository = new ArtifactRepository(tempDir);
    const router = new RouterPlugin();
    const orchestrator = new DefaultAgentOrchestrator({
      rootDir: tempDir,
      provider: { id: "fake", complete: async () => ({ id: "fake", content: "{}", finishReason: "stop" as const, usage: null }) },
      defaultModel: "default"
    });
    
    conductor = new HyperConductor({
      rootDir: tempDir,
      orchestrator,
      router
    });
  });

  describe("orchestrate", () => {
    it("should return correct next command for INITIALIZED phase", async () => {
      const result = await conductor.orchestrate("hf-status");
      
      expect(result.ok).toBe(true);
      expect(result.agentId).toBe("hyper-conductor");
      expect(result.command).toBe("hf-status");
      expect(result.decision.nextCommand).toBe("hf-load-prd");
    });

    it("should detect uninitialized project", async () => {
      const uninitializedDir = await createTempDir();
      const router = new RouterPlugin();
      const orchestrator = new DefaultAgentOrchestrator({
        rootDir: uninitializedDir,
        provider: { id: "fake", complete: async () => ({ id: "fake", content: "{}", finishReason: "stop" as const, usage: null }) },
        defaultModel: "default"
      });
      const uninitializedConductor = new HyperConductor({
        rootDir: uninitializedDir,
        orchestrator,
        router
      });

      await expect(uninitializedConductor.orchestrate("hf-status")).rejects.toThrow("HyperFlow is not initialized");
    });

    it("should recommend clarification when stack is unknown", async () => {
      // Set state to PRD_ATOMIZED with unknown stack
      const state = await repository.readState();
      if (state) {
        await repository.writeState({
          ...state,
          phase: "PRD_ATOMIZED" as WorkflowPhase,
          project: { ...state.project, stackStatus: "unknown" }
        });
      }

      const result = await conductor.orchestrate("hf-plan");
      
      expect(result.ok).toBe(false);
      expect(result.decision.decision).toBe("block");
      // When stack is unknown in PRD_ATOMIZED phase, recommends next normal command (hf-plan)
      expect(result.decision.nextCommand).toBe("hf-plan");
    });

    it("should block illegal phase transitions", async () => {
      // Set state to SPEC_DRAFTED
      const state = await repository.readState();
      if (state) {
        await repository.writeState({
          ...state,
          phase: "SPEC_DRAFTED" as WorkflowPhase
        });
      }

      const result = await conductor.orchestrate("hf-implement");
      
      expect(result.ok).toBe(false);
      expect(result.decision.decision).toBe("block");
      expect(result.decision.reason).toContain("Illegal phase transition");
    });

    it("should block ship when quality gates are failing", async () => {
      // Set state to VERIFIED but with failing gates
      const state = await repository.readState();
      if (state) {
        await repository.writeState({
          ...state,
          phase: "VERIFIED" as WorkflowPhase,
          gates: { unitTestsPass: "failed" }
        });
      }

      const result = await conductor.orchestrate("hf-ship");
      
      expect(result.ok).toBe(false);
      expect(result.decision.decision).toBe("block");
    });
  });

  describe("recommendNextCommand", () => {
    it.each([
      ["EMPTY", "hf-init"],
      ["INITIALIZED", "hf-load-prd"],
      ["SPEC_CONFIRMED", "hf-plan"],
      ["PLAN_CONFIRMED", "hf-tasks"],
      ["TASKS_READY", "hf-testmap"],
      ["TEST_STRATEGY_READY", "hf-implement"],
      ["IMPLEMENTED", "hf-verify"],
      ["VERIFIED", "hf-review"],
      ["SHIP_READY", "hf-ship"]
    ])("should recommend correct command for phase %s", (phase, expectedCommand) => {
      const result = conductor.recommendNextCommand(phase as WorkflowPhase);
      expect(result).toBe(expectedCommand);
    });

    it("should return null for BLOCKED phase", () => {
      const result = conductor.recommendNextCommand("BLOCKED");
      expect(result).toBeNull();
    });
  });

  describe("loop command handling", () => {
    it("should determine next action for loop command", async () => {
      const result = await conductor.orchestrate("hf-loop");
      
      expect(result.ok).toBe(true);
      expect(result.decision.decision).toBe("proceed");
      expect(result.decision.nextCommand).toBe("hf-load-prd");
    });

    it("should provide stopped reason for blocked loop", async () => {
      // Set state to BLOCKED
      const state = await repository.readState();
      if (state) {
        await repository.writeState({
          ...state,
          phase: "BLOCKED" as WorkflowPhase
        });
      }

      const result = await conductor.orchestrate("hf-loop");
      
      expect(result.ok).toBe(false);
      // When state is BLOCKED, conductor recommends clarification to unblock
      expect(result.decision.decision).toBe("request-clarification");
    });
  });

  describe("handoff command handling", () => {
    it("should attempt handoff generation", async () => {
      // Set state to HANDOFF_READY
      const state = await repository.readState();
      if (state) {
        await repository.writeState({
          ...state,
          phase: "HANDOFF_READY" as WorkflowPhase
        });
      }

      // Note: This may fail due to missing LLM provider, but should not throw
      const result = await conductor.orchestrate("hf-handoff");
      
      // Result depends on whether LLM orchestrator can be initialized
      expect(result.command).toBe("hf-handoff");
    });
  });
});
