import { mkdir, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { ArtifactRepository, atomicWriteFile } from "../core/artifacts/index.js";

export interface HandoffOptions {
  targetDir: string;
  taskId?: string | null;
  status: "completed" | "blocked" | "in_progress";
  summary: string;
  evidencePath?: string | null;
  failureSummary?: string | null;
  changedFiles?: string[];
  tests?: string[];
  nextAction?: string | null;
}

export interface HandoffResult {
  ok: boolean;
  path: string;
  summary: string;
}

export async function hf_handoff(options: HandoffOptions): Promise<HandoffResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const tasks = await repository.readTasks();
  const task = options.taskId === null || options.taskId === undefined ? null : tasks?.tasks.find((candidate) => candidate.id === options.taskId) ?? null;
  const decisions = await artifactSummaries(root, "decisions");
  const qualityReport = await readQualityReport(root);
  const path = join(root, ".hyperflow", "handoff.md");
  const currentTask = task === null ? options.taskId ?? state?.currentTaskId ?? "none" : `${task.id} - ${task.title}`;
  const remaining = tasks?.tasks.filter((candidate) => !tasks.completed.includes(candidate.id) && candidate.status !== "passed") ?? [];
  const knownFailures = qualityReport?.failures ?? (options.failureSummary === null || options.failureSummary === undefined ? [] : [options.failureSummary]);
  const lines = [
    "# HyperFlow Handoff",
    "",
    `Updated: ${new Date().toISOString()}`,
    `Phase: ${state?.phase ?? "UNINITIALIZED"}`,
    `Active plan: ${state?.activePlanId ?? "none"}`,
    `Current task: ${currentTask}`,
    `Status: ${options.status}`,
    "",
    "## Summary",
    "",
    options.summary,
    "",
    "## Decisions",
    "",
    ...(decisions.length === 0 ? ["- No decisions recorded."] : decisions.map((decision) => `- ${decision}`)),
    "",
    "## Tasks",
    "",
    ...(tasks === null ? ["- No task graph available."] : tasks.tasks.map((candidate) => `- ${candidate.id} [${candidate.status}]: ${candidate.title}`)),
    "",
    "## Changed files",
    "",
    ...(options.changedFiles?.length === 0 || options.changedFiles === undefined ? ["- Not recorded for this handoff."] : options.changedFiles.map((file) => `- ${file}`)),
    "",
    "## Tests",
    "",
    ...(options.tests?.length === 0 || options.tests === undefined ? ["- See quality report for latest gate evidence."] : options.tests.map((test) => `- ${test}`)),
    "",
    "## Known failures",
    "",
    ...(knownFailures.length === 0 ? ["- None recorded."] : knownFailures.map((failure) => `- ${failure}`)),
    "",
    "## Evidence",
    "",
    `- Evidence: ${options.evidencePath ?? "not recorded"}`,
    `- Failure summary: ${options.failureSummary ?? "none"}`,
    `- Quality report: ${qualityReport === null ? "not recorded" : ".hyperflow/quality-report.json"}`,
    "",
    "## Next action",
    "",
    options.nextAction ?? nextAction(options.status, remaining.length, knownFailures.length),
    "",
    "## Remaining work",
    "",
    ...(remaining.length === 0 ? ["- No remaining tasks recorded."] : remaining.map((candidate) => `- ${candidate.id} [${candidate.status}]: ${candidate.title}`))
  ];
  await mkdir(join(root, ".hyperflow"), { recursive: true });
  await atomicWriteFile(path, `${lines.join("\n")}\n`);
  return { ok: true, path, summary: options.summary };
}

async function artifactSummaries(root: string, directoryName: "decisions"): Promise<string[]> {
  const directory = join(root, ".hyperflow", directoryName);
  const entries = await readdir(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const summaries: string[] = [];
  for (const entry of entries.filter((name) => name.endsWith(".md")).sort()) {
    const raw = await readFile(join(directory, entry), "utf8");
    const frontmatter = parseFrontmatter(raw);
    summaries.push(`${stringValue(frontmatter.id, entry.slice(0, -3))}: ${stringValue(frontmatter.title, entry.slice(0, -3))} [${stringValue(frontmatter.status, "unknown")}]`);
  }
  return summaries;
}

async function readQualityReport(root: string): Promise<{ failures: string[] } | null> {
  const raw = await readFile(join(root, ".hyperflow", "quality-report.json"), "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return null;
    throw error;
  });
  if (raw === null) return null;
  const parsed = JSON.parse(raw) as { failures?: unknown };
  return { failures: Array.isArray(parsed.failures) ? parsed.failures.filter((failure): failure is string => typeof failure === "string") : [] };
}

function parseFrontmatter(markdown: string): Record<string, unknown> {
  if (!markdown.startsWith("---\n")) return {};
  const end = markdown.indexOf("\n---\n", 4);
  if (end === -1) return {};
  const frontmatter: Record<string, unknown> = {};
  for (const line of markdown.slice(4, end).split("\n")) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    frontmatter[line.slice(0, separator).trim()] = JSON.parse(line.slice(separator + 1).trim()) as unknown;
  }
  return frontmatter;
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function nextAction(status: HandoffOptions["status"], remainingTasks: number, failures: number): string {
  if (failures > 0) return "Fix failed quality gates, then rerun hf-verify.";
  if (status === "blocked") return "Resolve the blocker described above before continuing implementation.";
  if (remainingTasks > 0) return "Continue with hf-next or hf-implement for the next remaining task.";
  return "Proceed to ship readiness or archive the completed workflow.";
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
