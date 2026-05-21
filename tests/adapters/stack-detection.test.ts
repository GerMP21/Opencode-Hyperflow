import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, describe, expect, it } from "vitest";

import { detectProjectConventions } from "../../src/adapters/project-conventions.js";
import { detectStack, promptForStack } from "../../src/adapters/stack-detection.js";
import { selectTests } from "../../src/adapters/test-selection.js";
import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState } from "../../src/core/schemas/index.js";

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("stack adapters", () => {
  it("detects TypeScript Vite Vitest and recommends existing test commands", async () => {
    const root = fixture("typescript-vite-vitest");

    const stack = await detectStack(root);
    const conventions = await detectProjectConventions(root);
    const tests = selectTests(stack, conventions);

    expect(stack).toMatchObject({ status: "detected", languages: ["TypeScript"], packageManager: "npm" });
    expect(stack.frameworks).toContain("Vite");
    expect(stack.testRunners).toContain("Vitest");
    expect(conventions.sourceFolders).toContain("src");
    expect(conventions.testFilePatterns).toContain("*.test.{ts,tsx,js,jsx}");
    expect(tests).toMatchObject({ framework: "Vitest", unit: "npm test", lint: "npm run lint", typecheck: "npm run typecheck" });
    expect(tests.missingDependencies).not.toContain("vitest");
  });

  it("detects Python pytest and produces pytest commands without installing dependencies", async () => {
    const root = fixture("python-pytest");

    const stack = await detectStack(root);
    const tests = selectTests(stack, await detectProjectConventions(root));

    expect(stack.languages).toContain("Python");
    expect(stack.testRunners).toContain("pytest");
    expect(tests.unit).toBe("pytest");
    expect(tests.coverage).toBe("pytest --cov");
    expect(tests.missingDependencies).toContain("hypothesis");
  });

  it("detects Go and Rust native test baselines", async () => {
    const goStack = await detectStack(fixture("go-module"));
    const goTests = selectTests(goStack, await detectProjectConventions(fixture("go-module")));
    const rustStack = await detectStack(fixture("rust-cargo"));
    const rustTests = selectTests(rustStack, await detectProjectConventions(fixture("rust-cargo")));

    expect(goStack).toMatchObject({ languages: ["Go"], testRunners: ["go test"] });
    expect(goTests.unit).toBe("go test ./...");
    expect(rustStack).toMatchObject({ languages: ["Rust"], testRunners: ["cargo test"] });
    expect(rustTests.unit).toBe("cargo test");
    expect(rustTests.missingDependencies).toEqual(expect.arrayContaining(["cargo-llvm-cov", "proptest"]));
  });

  it("recognizes Next.js, Node API, and FastAPI frameworks", async () => {
    const next = await tempProject("next");
    await writeFile(join(next, "package.json"), JSON.stringify({ dependencies: { next: "latest", react: "latest" }, devDependencies: { typescript: "latest", jest: "latest" } }), "utf8");
    const api = await tempProject("api");
    await writeFile(join(api, "package.json"), JSON.stringify({ dependencies: { express: "latest" }, devDependencies: { vitest: "latest" } }), "utf8");
    const fastapi = await tempProject("fastapi");
    await writeFile(join(fastapi, "requirements.txt"), "fastapi\npytest\n", "utf8");

    expect((await detectStack(next)).frameworks).toContain("Next.js");
    expect((await detectStack(api)).frameworks).toContain("Express");
    expect((await detectStack(fastapi)).frameworks).toContain("FastAPI");
  });

  it("returns STACK_UNKNOWN for empty repos and writes a question artifact on request", async () => {
    const root = await tempProject("unknown");
    const repository = new ArtifactRepository(root);
    await repository.writeState({ ...createInitialState("unknown", "2026-01-01T00:00:00.000Z"), project: { ...createInitialState("unknown", "2026-01-01T00:00:00.000Z").project, root } });

    const stack = await detectStack(root);
    const question = await promptForStack(root, repository);

    expect(stack.status).toBe("unknown");
    expect(stack.questions).toHaveLength(2);
    expect(question.id).toBe("Q-0001");
    await expect(readFile(question.path, "utf8")).resolves.toContain("STACK_UNKNOWN");
  });
});

function fixture(name: string): string {
  return join(process.cwd(), "fixtures", name);
}

async function tempProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-stack-${name}-`));
  tempRoots.push(root);
  return root;
}
