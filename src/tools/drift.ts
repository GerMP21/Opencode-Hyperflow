import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

import { z } from "zod";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type ApprovalRecord, type Task } from "../core/schemas/index.js";

const DriftItemSchema = z.object({ path: z.string().min(1), reason: z.string().min(1), evidence: z.array(z.string().min(1)) }).strict();

const SpecDriftReportSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  ok: z.boolean(),
  unmappedImplementation: z.array(DriftItemSchema),
  unmappedTests: z.array(DriftItemSchema),
  unmappedContracts: z.array(DriftItemSchema),
  tasksWithoutSpecs: z.array(z.string().min(1)),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

const BehaviorDriftReportSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  ok: z.boolean(),
  changedFiles: z.array(z.string().min(1)),
  unapprovedChanges: z.array(DriftItemSchema),
  // Behavior-affecting changes that are covered by an accepted approval. These
  // are reported explicitly (never silently folded into "zero drift").
  approvedChanges: z.array(z.string().min(1)),
  approvals: z.array(z.string().min(1)),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type SpecDriftReport = z.infer<typeof SpecDriftReportSchema>;
export type BehaviorDriftReport = z.infer<typeof BehaviorDriftReportSchema>;

export interface DriftOptions { targetDir: string; }
export interface BehaviorDriftOptions { targetDir: string; changedFiles?: string[]; }

export async function hf_detect_spec_drift(options: DriftOptions): Promise<{ ok: boolean; path: string; report: SpecDriftReport }> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const tasks = (await repository.readTasks())?.tasks ?? [];
  const mappedFiles = new Map<string, Task[]>();
  for (const task of tasks) {
    for (const file of [...task.filesLikelyTouched, ...task.files]) {
      mappedFiles.set(normalize(file), [...(mappedFiles.get(normalize(file)) ?? []), task]);
    }
  }
  const implementation = await projectFiles(root, ["src", "app", "lib"]);
  const tests = await projectFiles(root, ["tests", "test", "spec"]);
  const contracts = await projectFiles(root, ["contracts", "openapi", "schemas"]);
  const unmappedImplementation = driftItems(implementation, mappedFiles, "Implementation file is not referenced by any spec-linked task.");
  const unmappedTests = driftItems(tests, mappedFiles, "Test file is not referenced by any spec-linked task.");
  const unmappedContracts = driftItems(contracts, mappedFiles, "Contract file is not referenced by any spec-linked task.");
  const tasksWithoutSpecs = tasks.filter((task) => task.specIds.length === 0 && task.related_specs.length === 0).map((task) => task.id);
  const report = SpecDriftReportSchema.parse({ version: CURRENT_SCHEMA_VERSION, ok: unmappedImplementation.length === 0 && unmappedTests.length === 0 && unmappedContracts.length === 0 && tasksWithoutSpecs.length === 0, unmappedImplementation, unmappedTests, unmappedContracts, tasksWithoutSpecs, generatedAt: new Date().toISOString() });
  const path = join(root, ".hyperflow", "drift", "spec-drift.json");
  await atomicWriteJson(path, report);
  return { ok: report.ok, path, report };
}

export async function hf_detect_behavior_drift(options: BehaviorDriftOptions): Promise<{ ok: boolean; path: string; report: BehaviorDriftReport }> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const changedFiles = options.changedFiles?.map(normalize) ?? await changedFilesFromGit(root);
  const state = await repository.readState();
  const approvals = (state?.approvals.records ?? []).filter(isAcceptedBehaviorApproval).map((approval) => approval.id);
  const behaviorChanges = changedFiles.filter((file) => behaviorFile(file));
  const approvedChanges = approvals.length > 0 ? behaviorChanges : [];
  const unapprovedChanges = approvals.length > 0 ? [] : behaviorChanges.map((file) => ({ path: file, reason: "Behavior-affecting refactor change has no accepted refactor-behavior-change approval.", evidence: ["state.approvals.records"] }));
  const report = BehaviorDriftReportSchema.parse({ version: CURRENT_SCHEMA_VERSION, ok: unapprovedChanges.length === 0, changedFiles, unapprovedChanges, approvedChanges, approvals, generatedAt: new Date().toISOString() });
  const path = join(root, ".hyperflow", "drift", "behavior-drift.json");
  await atomicWriteJson(path, report);
  return { ok: report.ok, path, report };
}

async function projectFiles(root: string, directories: string[]): Promise<string[]> {
  const batches = await Promise.all(directories.map((directory) => walk(join(root, directory), root)));
  return [...new Set(batches.flat())].sort();
}

async function walk(directory: string, root: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => isFileNotFoundError(error) ? [] : Promise.reject(error));
  const files: string[] = [];
  for (const entry of entries) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(absolute, root));
    if (entry.isFile() && /\.(?:ts|tsx|js|jsx|mjs|cjs|json|ya?ml|md)$/.test(entry.name)) files.push(normalize(relative(root, absolute)));
  }
  return files;
}

function driftItems(files: string[], mappedFiles: Map<string, Task[]>, reason: string): Array<z.infer<typeof DriftItemSchema>> {
  return files.filter((file) => !mappedFiles.has(file)).map((file) => ({ path: file, reason, evidence: [".hyperflow/tasks.json"] }));
}

async function changedFilesFromGit(root: string): Promise<string[]> {
  const git = await readFile(join(root, ".git", "HEAD"), "utf8").then(() => true).catch(() => false);
  if (!git) return [];
  const { spawn } = await import("node:child_process");
  return new Promise((resolveFiles) => {
    const child = spawn("git", ["diff", "--name-only", "HEAD"], { cwd: root, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let stdout = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.on("error", () => resolveFiles([]));
    child.on("close", () => resolveFiles(stdout.split(/\r?\n/).map(normalize).filter(Boolean)));
  });
}

function isAcceptedBehaviorApproval(approval: ApprovalRecord): boolean {
  return approval.kind === "refactor-behavior-change" && approval.status === "approved";
}

function behaviorFile(file: string): boolean {
  return /^(src|app|lib)\//.test(file) && !/\.(?:md|json|ya?ml)$/.test(file);
}

function normalize(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "");
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
