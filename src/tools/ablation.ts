import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, relative, resolve } from "node:path";

import { z } from "zod";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION } from "../core/schemas/index.js";
import { hf_run_tests, type TestRunResult } from "./testing.js";

const AblationRunSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  target: z.string().min(1),
  targetFile: z.string().min(1),
  ablation: z.string().min(1),
  command: z.string().min(1).nullable(),
  status: z.enum(["sensitive", "weak", "setup-required", "error"]),
  testsFailedAsExpected: z.boolean(),
  meaningfulCoverage: z.boolean(),
  restore: z.object({ active: z.boolean(), preHash: z.string().min(1), postHash: z.string().min(1), preDiff: z.string(), postDiff: z.string(), restored: z.boolean() }).strict(),
  result: z.unknown().nullable(),
  error: z.string().min(1).nullable(),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type AblationRun = z.infer<typeof AblationRunSchema>;

export interface RunAblationOptions {
  targetDir: string;
  target: string;
  targetFile: string;
  find: string;
  replace: string;
  command?: string | null;
  timeoutMs?: number;
  crashAfterPatch?: boolean;
}

export interface RunAblationResult {
  ok: boolean;
  status: AblationRun["status"];
  path: string;
  run: AblationRun;
}

export async function hf_run_ablation(options: RunAblationOptions): Promise<RunAblationResult> {
  const root = resolve(options.targetDir);
  const absoluteTarget = resolve(root, options.targetFile);
  if (!absoluteTarget.startsWith(`${root}/`) && absoluteTarget !== root) throw new Error("Ablation target must stay inside targetDir.");
  if (options.find === "") throw new Error("Ablation requires a non-empty find string.");

  const repository = new ArtifactRepository(root);
  const original = await readFile(absoluteTarget, "utf8");
  if (!original.includes(options.find)) throw new Error(`Ablation target did not contain requested text: ${options.find}`);
  const preHash = hash(original);
  const preDiff = await gitDiff(root, options.targetFile);
  const generatedAt = new Date().toISOString();
  let result: TestRunResult | null = null;
  let error: string | null = null;
  let command = options.command;

  try {
    await writeFile(absoluteTarget, original.replace(options.find, options.replace), "utf8");
    if (options.crashAfterPatch === true) throw new Error("Injected ablation crash after patch.");
    const testMap = await repository.readTestMap();
    command = command ?? testMap?.unit ?? testMap?.integration ?? null;
    if (command !== null) result = await hf_run_tests({ targetDir: root, command, timeoutMs: options.timeoutMs ?? 120_000, logName: "ablation" });
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    await writeFile(absoluteTarget, original, "utf8");
  }

  const restored = await readFile(absoluteTarget, "utf8");
  const postHash = hash(restored);
  const postDiff = await gitDiff(root, options.targetFile);
  const restore = { active: true, preHash, postHash, preDiff, postDiff, restored: postHash === preHash && postDiff === preDiff };
  if (!restore.restored) throw new Error("Ablation restore guard failed: post-run source differs from pre-run source.");

  const testsFailedAsExpected = result?.ok === false;
  const status = command === null ? "setup-required" : error !== null && result === null ? "error" : testsFailedAsExpected ? "sensitive" : "weak";
  const run = AblationRunSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    target: options.target,
    targetFile: relative(root, absoluteTarget),
    ablation: `${short(options.find)} -> ${short(options.replace)}`,
    command: command ?? null,
    status,
    testsFailedAsExpected,
    meaningfulCoverage: testsFailedAsExpected,
    restore,
    result,
    error,
    generatedAt
  });
  const path = join(root, ".hyperflow", "ablation", "latest.json");
  await mkdir(join(root, ".hyperflow", "ablation"), { recursive: true });
  await atomicWriteJson(path, run);
  await incrementMetric(repository, "ablationRuns");
  return { ok: status === "sensitive", status, path, run };
}

function gitDiff(root: string, targetFile: string): Promise<string> {
  return new Promise((resolveDiff) => {
    const child = spawn("git", ["diff", "--", targetFile], { cwd: root, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (err) => resolveDiff(`git diff unavailable: ${err.message}`));
    child.on("close", (code) => resolveDiff(code === 0 ? stdout : `git diff exited ${code}: ${stderr}`));
  });
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function short(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 80) || "<empty>";
}

async function incrementMetric(repository: ArtifactRepository, metric: "ablationRuns"): Promise<void> {
  const state = await repository.readState();
  if (state === null) return;
  await repository.writeState({ ...state, updatedAt: new Date().toISOString(), metrics: { ...state.metrics, [metric]: state.metrics[metric] + 1 } });
}
