import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, createInitialState, type QualityGate, type TestMap } from "../../src/core/schemas/index.js";
import { deriveCiSteps, hf_generate_ci, renderCi } from "../../src/tools/ci.js";

/**
 * Generated CI reflects the project (task 6.9): every step is derived from the
 * test map or a configured gate, a required gate fails the build, fuzz smoke
 * is advisory unless required, and nothing is invented — no provider, no
 * command, no deploy step.
 */

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function testMap(overrides: Partial<TestMap> = {}): TestMap {
  return {
    version: 1,
    language: "TypeScript",
    framework: "Vitest",
    packageManager: "pnpm",
    unit: "pnpm test",
    integration: null,
    bdd: null,
    property: null,
    fuzz: null,
    coverage: null,
    lint: "pnpm lint",
    typecheck: "pnpm typecheck",
    commands: { build: "pnpm build" },
    missingDependencies: [],
    ...overrides
  };
}

function gate(id: string, required: boolean, command: string | null = null): QualityGate {
  return { id, name: id, status: "pending", command, required, lastRunAt: null, details: null };
}

describe("deriveCiSteps", () => {
  it("uses the project's own pnpm commands and nothing it did not derive", () => {
    const { steps } = deriveCiSteps(testMap(), "pnpm", []);

    expect(steps.map((step) => step.command)).toEqual(["pnpm install --frozen-lockfile", "pnpm lint", "pnpm typecheck", "pnpm test", "pnpm build"]);
    expect(steps.every((step) => step.blocking)).toBe(true);
  });

  it("adds a blocking security step and a blocking coverage step for required gates", () => {
    const { steps } = deriveCiSteps(testMap({ coverage: "pnpm coverage" }), "pnpm", [
      gate("securityReviewPasses", true, "pnpm audit --prod"),
      gate("coverageMinimum", true)
    ]);

    expect(steps).toContainEqual({ name: "securityReviewPasses", command: "pnpm audit --prod", blocking: true, source: "gate.securityReviewPasses" });
    expect(steps).toContainEqual({ name: "coverageMinimum", command: "pnpm coverage", blocking: true, source: "testMap.coverage" });
  });

  it("keeps fuzz smoke advisory unless its gate is required", () => {
    const map = testMap({ fuzz: "pnpm fuzz:smoke" });

    const advisory = deriveCiSteps(map, "pnpm", [gate("fuzzSmokePasses", false)]).steps.find((step) => step.name === "fuzzSmokePasses");
    const blocking = deriveCiSteps(map, "pnpm", [gate("fuzzSmokePasses", true)]).steps.find((step) => step.name === "fuzzSmokePasses");

    expect(advisory?.blocking).toBe(false);
    expect(blocking?.blocking).toBe(true);
    expect(renderCi("github-actions", deriveCiSteps(map, "pnpm", [gate("fuzzSmokePasses", false)]).steps)).toMatch(
      /name: fuzzSmokePasses\n {8}continue-on-error: true\n {8}run: pnpm fuzz:smoke/
    );
  });

  it("reports a required gate with no command instead of inventing one", () => {
    const { steps, unrunnableRequiredGates } = deriveCiSteps(testMap(), "pnpm", [gate("securityReviewPasses", true)]);

    expect(steps.some((step) => step.name === "securityReviewPasses")).toBe(false);
    expect(unrunnableRequiredGates).toEqual(["securityReviewPasses"]);
    expect(renderCi("gitlab-ci", steps, unrunnableRequiredGates)).toContain("# securityReviewPasses is required but names no command");
  });

  it("splits advisory steps into an allow_failure job on GitLab", () => {
    const { steps } = deriveCiSteps(testMap({ fuzz: "pnpm fuzz:smoke" }), "pnpm", [gate("fuzzSmokePasses", false)]);
    const rendered = renderCi("gitlab-ci", steps);

    expect(rendered).toMatch(/advisory:\n {2}stage: quality\n {2}allow_failure: true\n {2}script:\n {4}- pnpm fuzz:smoke/);
    expect(rendered.split("advisory:")[0]).not.toContain("pnpm fuzz:smoke");
  });

  it("never emits a deploy, publish or release step", () => {
    const { steps } = deriveCiSteps(testMap({ coverage: "pnpm coverage", fuzz: "pnpm fuzz" }), "pnpm", [gate("securityReviewPasses", true, "pnpm audit")]);
    for (const provider of ["github-actions", "gitlab-ci"] as const) {
      expect(renderCi(provider, steps)).not.toMatch(/\b(deploy|publish|npm publish|gh release|kubectl|docker push)\b/);
    }
  });
});

describe("hf_generate_ci", () => {
  async function project(withProvider: boolean): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-ci-"));
    roots.push(root);
    const repository = new ArtifactRepository(root);
    const base = createInitialState("ci", "2026-01-01T00:00:00.000Z");
    await repository.writeState({ ...base, project: { ...base.project, packageManager: "pnpm" } });
    await repository.writeTestMap(testMap({ coverage: "pnpm coverage" }));
    await mkdir(join(root, ".hyperflow"), { recursive: true });
    await writeFile(
      join(root, ".hyperflow", "quality-gates.json"),
      JSON.stringify({ version: CURRENT_SCHEMA_VERSION, gates: [gate("coverageMinimum", true), gate("securityReviewPasses", true, "pnpm audit --prod")] }),
      "utf8"
    );
    if (withProvider) {
      await mkdir(join(root, ".github", "workflows"), { recursive: true });
      await writeFile(join(root, ".github", "workflows", "ci.yml"), "name: existing\n", "utf8");
    }
    return root;
  }

  it("writes the derived workflow under .hyperflow/ci and leaves the live CI untouched", async () => {
    const root = await project(true);

    const result = await hf_generate_ci({ targetDir: root });

    expect(result).toMatchObject({ ok: true, provider: "github-actions", path: join(root, ".hyperflow", "ci", "github-actions.yml") });
    const workflow = await readFile(join(root, ".hyperflow", "ci", "github-actions.yml"), "utf8");
    expect(workflow).toContain("run: pnpm audit --prod");
    expect(workflow).toContain("run: pnpm coverage");
    expect(await readdir(join(root, ".github", "workflows"))).toEqual(["ci.yml"]);
    expect(await readFile(join(root, ".github", "workflows", "ci.yml"), "utf8")).toBe("name: existing\n");
  });

  it("invents no provider when none is detected", async () => {
    const root = await project(false);

    const result = await hf_generate_ci({ targetDir: root });

    expect(result).toMatchObject({ ok: false, provider: null, path: null });
    expect(result.message).toContain("none is invented");
    await expect(readdir(join(root, ".hyperflow", "ci"))).rejects.toMatchObject({ code: "ENOENT" });
  });
});
