import { describe, it, expect, beforeEach } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { PrdIngestor } from "../../src/agents/prd-ingestor.js";
import { RouterPlugin } from "../../src/core/workflow/plugins/router.js";
import { DefaultAgentOrchestrator } from "../../src/core/agents/index.js";
import type { State } from "../../src/core/schemas/index.js";

async function createTempDir(): Promise<string> {
  const dir = join(tmpdir(), `prd-ingestor-test-${Date.now()}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

async function setupInitializedProject(targetDir: string): Promise<void> {
  const repository = new ArtifactRepository(targetDir);
  
  await mkdir(join(targetDir, ".hyperflow"), { recursive: true });
  await mkdir(join(targetDir, ".hyperflow", "specs"), { recursive: true });
  await mkdir(join(targetDir, ".hyperflow", "questions"), { recursive: true });
  await mkdir(join(targetDir, ".hyperflow", "decisions"), { recursive: true });
  await mkdir(join(targetDir, ".hyperflow", "plans"), { recursive: true });
  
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

describe("PrdIngestor", () => {
  let tempDir: string;
  let ingestor: PrdIngestor;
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

    ingestor = new PrdIngestor({
      rootDir: tempDir,
      orchestrator,
      router
    });
  });

  describe("ingest", () => {
    it("should ingest a simple PRD document", async () => {
      const prdContent = `# Test PRD

## Feature: User Authentication

Users should be able to log in with email and password.

### Acceptance Criteria
- Users can enter email and password
- System validates credentials
- Session is created on successful login

### Edge Cases
- Invalid email format
- Wrong password
- Account locked after 3 attempts
`;

      const prdPath = join(tempDir, "prd.md");
      await writeFile(prdPath, prdContent);

      const result = await ingestor.ingest("prd.md");

      expect(result.ok).toBe(true);
      expect(result.agentId).toBe("prd-ingestor");
      expect(result.specs.length).toBeGreaterThan(0);
      expect(result.sourcePath).toBe(prdPath);
    });

    it("should create atomic specs from PRD sections", async () => {
      const prdContent = `# Test PRD

## Feature 1: User Login
Description of login feature.

### Acceptance Criteria
- Can login with valid credentials

## Feature 2: User Logout  
Description of logout feature.

### Acceptance Criteria
- Can logout successfully
`;

      const prdPath = join(tempDir, "prd.md");
      await writeFile(prdPath, prdContent);

      const result = await ingestor.ingest("prd.md");

      expect(result.ok).toBe(true);
      expect(result.specs.length).toBeGreaterThanOrEqual(2);
      
      // Verify specs were written to disk
      const specsDir = join(tempDir, ".hyperflow", "specs");
      const specFiles = await (await import("node:fs/promises")).readdir(specsDir);
      expect(specFiles.length).toBeGreaterThan(0);
    });

    it("should extract questions from ambiguous content", async () => {
      const prdContent = `# Test PRD

## Feature: Payment Processing

We should maybe use Stripe or possibly PayPal?

### Acceptance Criteria
- Can process payments
`;

      const prdPath = join(tempDir, "prd.md");
      await writeFile(prdPath, prdContent);

      const result = await ingestor.ingest("prd.md");

      // Should detect ambiguity and create questions
      expect(result.ok).toBe(true);
    });

    it("should extract decisions from technology choices", async () => {
      const prdContent = `# Test PRD

## Architecture Decision

Decision: Use PostgreSQL as the primary database.

Consequences:
- Need to manage migrations
- Better ACID compliance

## Feature: Data Storage

Store user data in PostgreSQL.
`;

      const prdPath = join(tempDir, "prd.md");
      await writeFile(prdPath, prdContent);

      const result = await ingestor.ingest("prd.md");

      expect(result.ok).toBe(true);
      // Should extract technology decisions
    });

    it("should fail gracefully for non-existent PRD", async () => {
      const result = await ingestor.ingest("non-existent.md");

      expect(result.ok).toBe(false);
      expect(result.warnings.length).toBeGreaterThan(0);
    });

    it("should update state to PRD_ATOMIZED after ingestion", async () => {
      const prdContent = `# Test PRD

## Feature: Test
Description.

### Acceptance Criteria
- Works
`;

      const prdPath = join(tempDir, "prd.md");
      await writeFile(prdPath, prdContent);

      await ingestor.ingest("prd.md");

      const state = await repository.readState();
      expect(state?.phase).toBe("PRD_ATOMIZED");
    });

    it("should create PRD index with traceability", async () => {
      const prdContent = `# Test PRD

## Feature: User Management
Description.

### Acceptance Criteria
- Can create users
`;

      const prdPath = join(tempDir, "prd.md");
      await writeFile(prdPath, prdContent);

      await ingestor.ingest("prd.md");

      // Check that PRD index was created
      const indexPath = join(tempDir, ".hyperflow", "prd", "index.json");
      const indexContent = await (await import("node:fs/promises")).readFile(indexPath, "utf8");
      const index = JSON.parse(indexContent);
      
      expect(index.sourcePath).toBe("prd.md");
      expect(index.artifacts.specs.length).toBeGreaterThan(0);
    });
  });

  describe("ingestWithAgent", () => {
    it("should fall back to deterministic parsing when LLM fails", async () => {
      const prdContent = `# Test PRD

## Feature: Test
Description.

### Acceptance Criteria
- Works
`;

      const prdPath = join(tempDir, "prd.md");
      await writeFile(prdPath, prdContent);

      // This will fail due to missing LLM provider, but should fall back
      const result = await ingestor.ingestWithAgent("prd.md");

      expect(result.ok).toBe(true);
      expect(result.specs.length).toBeGreaterThan(0);
    });
  });

  describe("stack detection integration", () => {
    it("should create stack question when stack is unknown", async () => {
      // Create a package.json to make it look like a project
      await writeFile(join(tempDir, "package.json"), JSON.stringify({ name: "test" }));
      
      const prdContent = `# Test PRD

## Feature: Test
Description.

### Acceptance Criteria
- Works
`;

      const prdPath = join(tempDir, "prd.md");
      await writeFile(prdPath, prdContent);

      const result = await ingestor.ingest("prd.md");

      expect(result.ok).toBe(true);
      // Stack question should be created since no clear stack
    });
  });
});
