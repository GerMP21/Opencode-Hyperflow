import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, cp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

import type ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

import { hf_run_ablation, planAblationMutation } from "../../src/tools/index.js";

const roots: string[] = [];
const find = 'return user?.role === "admin";';
const requireFromRepo = createRequire(join(process.cwd(), "package.json"));

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("AST-aware ablation", () => {
  it("replaces a function body structurally and fails tests for behavioural reasons", async () => {
    const root = await structuralProject("behaviour");
    const before = await readFile(join(root, "src", "auth.js"), "utf8");

    const plan = await planAblationMutation({ targetDir: root, targetFile: "src/auth.js", target: "auth.canAccess" });

    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.mutation.mode).toBe("ast");
    expect(plan.mutation.functionName).toBe("canAccess");
    expect(plan.mutation.kind).toBe("throw-error");
    expect(plan.mutation.source).not.toBe(before);
    expect(plan.mutation.source).toContain("hyperflow ablation: canAccess disabled");
    expect(syntaxErrors(plan.mutation.source, "auth.js")).toEqual([]);

    const result = await hf_run_ablation({ targetDir: root, target: "auth.canAccess", targetFile: "src/auth.js", find, replace: "return true;" });
    const failureOutput = `${result.run.result?.stdout ?? ""}\n${result.run.result?.stderr ?? ""}`;

    expect(result.status).toBe("sensitive");
    expect(result.run.testsFailedAsExpected).toBe(true);
    expect(result.run.mode).toBe("ast");
    expect(result.run.mutation).toEqual({ file: "src/auth.js", target: "auth.canAccess", kind: "throw-error" });
    expect(failureOutput).toContain("hyperflow ablation: canAccess disabled");
    expect(failureOutput).not.toMatch(/SyntaxError|Unexpected token|Cannot find module/);
  }, 30_000);

  it("falls back to the string strategy and reports patch mode when the target cannot be parsed", async () => {
    const root = await structuralProject("fallback");
    const broken = 'function canAccess(user) {\n  return user?.role === "admin"\n';
    await writeFile(join(root, "src", "auth.js"), broken, "utf8");

    const result = await hf_run_ablation({ targetDir: root, target: "auth.canAccess", targetFile: "src/auth.js", find: 'return user?.role === "admin"', replace: "return true;" });

    expect(result.run.mode).toBe("patch");
    expect(result.run.modeReason).toBe("target-parse-error");
    expect(result.run.mutation).toBeNull();
    expect(result.run.restore.restored).toBe(true);
    await expect(readFile(join(root, "src", "auth.js"), "utf8")).resolves.toBe(broken);
  }, 30_000);

  it("restores the source byte-for-byte after a structural run and leaves git diff empty", async () => {
    const root = await structuralProject("restore");
    const path = join(root, "src", "auth.js");
    const before = await readFile(path, "utf8");
    const beforeHash = hash(before);

    const result = await hf_run_ablation({ targetDir: root, target: "auth.canAccess", targetFile: "src/auth.js", find, replace: "return true;" });

    expect(result.run.mode).toBe("ast");
    expect(result.run.restore.restored).toBe(true);
    expect(hash(await readFile(path, "utf8"))).toBe(beforeHash);

    const diff = await gitDiff(root, "src/auth.js");
    expect(diff.code).toBe(0);
    expect(diff.stdout).toBe("");
    expect(diff.stderr).toBe("");
  }, 30_000);

  it("records the structural mode and mutant in the latest artifact", async () => {
    const root = await structuralProject("artifact");

    await hf_run_ablation({ targetDir: root, target: "auth.canAccess", targetFile: "src/auth.js", find, replace: "return true;" });

    const recorded: unknown = JSON.parse(await readFile(join(root, ".hyperflow", "ablation", "latest.json"), "utf8"));
    expect(recorded).toMatchObject({ mode: "ast", mutation: { file: "src/auth.js", target: "auth.canAccess", kind: "throw-error" } });
  }, 30_000);
});

async function structuralProject(name: string): Promise<string> {
  // The temp root must live inside this repository so `createRequire(root/package.json)`
  // can resolve this package's TypeScript devDependency, as a target project would.
  const root = await mkdtemp(join(process.cwd(), `.ablation-ast-${name}-`));
  roots.push(root);
  await cp(resolve("fixtures/ablation-auth-project"), root, { recursive: true });
  return root;
}

function syntaxErrors(source: string, fileName: string): readonly ts.Diagnostic[] {
  const api = requireFromRepo("typescript") as typeof import("typescript");
  const output = api.transpileModule(source, {
    compilerOptions: { allowJs: true, target: api.ScriptTarget.Latest, module: api.ModuleKind.CommonJS },
    fileName,
    reportDiagnostics: true
  });
  return (output.diagnostics ?? []).filter((diagnostic) => diagnostic.category === api.DiagnosticCategory.Error);
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function gitDiff(cwd: string, target: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolveDiff, reject) => {
    const child = spawn("git", ["diff", "--", target], { cwd, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", reject);
    child.on("close", (code) => resolveDiff({ code, stdout, stderr }));
  });
}
