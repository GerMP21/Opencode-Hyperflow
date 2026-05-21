import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { hf_run_ablation } from "../../src/tools/index.js";
import { runAblateCommand } from "../../src/workflows/commands/ablate.js";

const roots: string[] = [];
const originalAuth = "function canAccess(user) {\n  return user?.role === \"admin\";\n}\n\nmodule.exports = { canAccess };\n";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("ablation tools and command", () => {
  it("restores source after tests fail as expected", async () => {
    const root = await ablationProject("sensitive");

    const result = await runAblateCommand({ target: root, ablationTarget: "auth.canAccess", targetFile: "src/auth.js", find: "return user?.role === \"admin\";", replace: "return true;" });

    expect(result.ok).toBe(true);
    expect(result.ablation.status).toBe("sensitive");
    expect(result.ablation.run.testsFailedAsExpected).toBe(true);
    expect(result.ablation.run.restore.restored).toBe(true);
    await expect(readFile(join(root, "src", "auth.js"), "utf8")).resolves.toBe(originalAuth);
  });

  it("restores source when ablated tests still pass", async () => {
    const root = await ablationProject("weak");

    const result = await hf_run_ablation({ targetDir: root, target: "auth.canAccess", targetFile: "src/auth.js", find: "return user?.role === \"admin\";", replace: "return user?.role === \"admin\" || user?.role === \"owner\";" });

    expect(result.ok).toBe(false);
    expect(result.status).toBe("weak");
    expect(result.run.meaningfulCoverage).toBe(false);
    expect(result.run.restore.restored).toBe(true);
    await expect(readFile(join(root, "src", "auth.js"), "utf8")).resolves.toBe(originalAuth);
  });

  it("restores source after an injected crash", async () => {
    const root = await ablationProject("crash");

    const result = await hf_run_ablation({ targetDir: root, target: "auth.canAccess", targetFile: "src/auth.js", find: "return user?.role === \"admin\";", replace: "return true;", crashAfterPatch: true });

    expect(result.ok).toBe(false);
    expect(result.status).toBe("error");
    expect(result.run.error).toContain("Injected ablation crash");
    expect(result.run.restore.restored).toBe(true);
    await expect(readFile(join(root, "src", "auth.js"), "utf8")).resolves.toBe(originalAuth);
  });
});

async function ablationProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-ablation-${name}-`));
  roots.push(root);
  await cp(resolve("fixtures/ablation-auth-project"), root, { recursive: true });
  return root;
}
