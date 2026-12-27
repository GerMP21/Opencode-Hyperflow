import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { relativePosix } from "../core/paths.js";

import { z } from "zod";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type QualityGate } from "../core/schemas/index.js";
import { hf_run_tests, type TestRunResult } from "./testing.js";

const CommandGateRunSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  id: z.string().min(1),
  status: z.enum(["passed", "failed", "setup-required"]),
  command: z.string().min(1).nullable(),
  required: z.boolean(),
  result: z.unknown().nullable(),
  details: z.string().min(1),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type CommandGateRun = z.infer<typeof CommandGateRunSchema>;

export interface RunConfiguredGateOptions {
  targetDir: string;
  command?: string | null;
}

export interface RunConfiguredGateResult {
  ok: boolean;
  status: "passed" | "failed" | "setup-required";
  gate: QualityGate;
  result: TestRunResult | null;
  path: string;
}

export async function hf_run_lint(options: RunConfiguredGateOptions): Promise<RunConfiguredGateResult> {
  return runConfiguredGate(resolve(options.targetDir), "lint", "Lint", options.command, true);
}

export async function hf_run_typecheck(options: RunConfiguredGateOptions): Promise<RunConfiguredGateResult> {
  return runConfiguredGate(resolve(options.targetDir), "typecheck", "Type check", options.command, true);
}

export async function hf_run_coverage(options: RunConfiguredGateOptions): Promise<RunConfiguredGateResult> {
  return runConfiguredGate(resolve(options.targetDir), "coverage", "Coverage", options.command, true);
}

async function runConfiguredGate(root: string, id: "lint" | "typecheck" | "coverage", name: string, overrideCommand: string | null | undefined, required: boolean): Promise<RunConfiguredGateResult> {
  const repository = new ArtifactRepository(root);
  const testMap = await repository.readTestMap();
  const command = overrideCommand ?? testMap?.[id] ?? null;
  const generatedAt = new Date().toISOString();
  if (command === null) {
    const details = `No ${id} command is configured in .hyperflow/test-map.json.`;
    const gate: QualityGate = { id, name, status: "setup-required", command: null, required, lastRunAt: generatedAt, details };
    const path = await writeGateRun(root, id, { version: CURRENT_SCHEMA_VERSION, id, status: "setup-required", command: null, required, result: null, details, generatedAt });
    await mergeQualityGate(root, gate);
    return { ok: false, status: "setup-required", gate, result: null, path };
  }
  const result = await hf_run_tests({ targetDir: root, command, logName: id });
  const status = result.ok ? "passed" : "failed";
  const details = `${name} ${status}. Evidence: ${result.logPath === null ? "not recorded" : relativePosix(root, result.logPath)}`;
  const gate: QualityGate = { id, name, status, command, required, lastRunAt: result.finishedAt, details };
  const path = await writeGateRun(root, id, { version: CURRENT_SCHEMA_VERSION, id, status, command, required, result, details, generatedAt });
  await mergeQualityGate(root, gate);
  return { ok: result.ok, status, gate, result, path };
}

async function writeGateRun(root: string, id: string, run: CommandGateRun): Promise<string> {
  const path = join(root, ".hyperflow", "verification", `${id}-gate.json`);
  await atomicWriteJson(path, CommandGateRunSchema.parse(run));
  return path;
}

async function mergeQualityGate(root: string, gate: QualityGate): Promise<void> {
  const path = join(root, ".hyperflow", "quality-report.json");
  const existing = await readFile(path, "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return null;
    throw error;
  });
  if (existing === null) return;
  const report = JSON.parse(existing) as { gates?: QualityGate[]; failures?: string[]; warnings?: string[] };
  const gates = [...(report.gates ?? []).filter((candidate) => candidate.id !== gate.id), gate];
  const failures = gates.filter((candidate) => candidate.required && candidate.status === "failed").map((candidate) => `${candidate.id}: ${candidate.details ?? "failed"}`);
  const warnings = gates.filter((candidate) => candidate.status === "setup-required" || candidate.status === "skipped").map((candidate) => `${candidate.id}: ${candidate.details ?? candidate.status}`);
  await atomicWriteJson(path, { ...report, gates, failures, warnings, overall: failures.length > 0 ? "failed" : warnings.length > 0 ? "warning" : "passed" });
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
