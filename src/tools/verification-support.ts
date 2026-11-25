import { mkdir, readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { atomicWriteJson } from "../core/artifacts/index.js";
import {
  defaultGateSettings,
  gateIds,
  gateNames,
  type GateDefaults,
  type GateId,
  type QualityGate,
  type TasksFile
} from "../core/schemas/index.js";

/**
 * Shared helpers for verification: the gate configuration reader, the evidence
 * writer, and the small parsers the gate evaluators use.
 */

export interface GateConfigEntry {
  required?: boolean;
  threshold?: number | null;
  maximum?: number | null;
  command?: string | null;
}

/**
 * The browser gate is additive and optional. It is not part of the sixteen
 * schema gate ids yet, so it is assembled locally here and read by id from
 * quality-gates.json.
 */
export const browserGateId = "browserE2ePasses" as const;
export type BrowserGateId = typeof browserGateId;
export type AnyGateId = GateId | BrowserGateId;

export const browserGateName = "Browser e2e passes";
export const browserGateDefaults: GateDefaults = { required: false, threshold: null, maximum: null };

export type GateConfig = Map<string, GateConfigEntry>;

export interface GateDraft {
  id: AnyGateId;
  status: QualityGate["status"];
  command: string | null;
  required: boolean;
  lastRunAt: string;
  details: string;
  threshold: number | null;
  maximum: number | null;
  value: number | null;
  durationMs: number;
}

export const legacyGateAliases: Record<string, GateId> = {
  typecheck: "typecheckPasses",
  lint: "lintPasses",
  unit: "unitTestsPass",
  coverage: "coverageMinimum",
  bdd: "bddPasses"
};

export const commandLogNames: Partial<Record<GateId, string>> = {
  unitTestsPass: "unit",
  typecheckPasses: "typecheck",
  lintPasses: "lint",
  coverageMinimum: "coverage",
  bddPasses: "bdd"
};

export async function readGateConfig(root: string): Promise<GateConfig> {
  const raw = await readFile(join(root, ".hyperflow", "quality-gates.json"), "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return null;
    throw error;
  });
  const config: GateConfig = new Map();
  if (raw === null) return config;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return config;
  }
  if (typeof parsed !== "object" || parsed === null || !("gates" in parsed)) return config;
  const entries = (parsed as { gates: unknown }).gates;
  if (!Array.isArray(entries)) return config;
  for (const candidate of entries) {
    if (typeof candidate !== "object" || candidate === null) continue;
    const record = candidate as Record<string, unknown>;
    const rawId = typeof record.id === "string" ? record.id : null;
    if (rawId === null) continue;
    const id: string | undefined = isGateId(rawId) || rawId === browserGateId ? rawId : legacyGateAliases[rawId];
    if (id === undefined) continue;
    const entry: GateConfigEntry = {};
    if (typeof record.required === "boolean") entry.required = record.required;
    if (typeof record.threshold === "number") entry.threshold = record.threshold;
    if (typeof record.maximum === "number") entry.maximum = record.maximum;
    if (typeof record.command === "string" || record.command === null) entry.command = record.command;
    config.set(id, entry);
  }
  return config;
}

export function isGateId(value: string): value is GateId {
  return (gateIds as readonly string[]).includes(value);
}

export function gateNameFor(id: AnyGateId): string {
  return id === browserGateId ? browserGateName : gateNames[id];
}

export function gateDefaultsFor(id: AnyGateId): GateDefaults {
  return id === browserGateId ? browserGateDefaults : defaultGateSettings[id];
}

export async function writeGateEvidence(root: string, id: string, payload: unknown): Promise<string> {
  const directory = join(root, ".hyperflow", "verification");
  await mkdir(directory, { recursive: true });
  const path = join(directory, `${id}.json`);
  await atomicWriteJson(path, { gate: id, recordedAt: new Date().toISOString(), evidence: payload });
  return path;
}

export async function readJsonObject(path: string): Promise<Record<string, unknown> | null> {
  const raw = await readFile(path, "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return null;
    throw error;
  });
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export async function readFrontmatterArtifacts(root: string, directory: "questions"): Promise<Array<{ file: string; frontmatter: Record<string, unknown> }>> {
  const dir = join(root, ".hyperflow", directory);
  const entries = await readdir(dir).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const artifacts: Array<{ file: string; frontmatter: Record<string, unknown> }> = [];
  for (const entry of entries.filter((name) => name.endsWith(".md")).sort()) {
    const raw = await readFile(join(dir, entry), "utf8");
    artifacts.push({ file: entry.slice(0, -3), frontmatter: parseFrontmatter(raw) });
  }
  return artifacts;
}

export function parseFrontmatter(markdown: string): Record<string, unknown> {
  if (!markdown.startsWith("---\n")) return {};
  const end = markdown.indexOf("\n---\n", 4);
  if (end === -1) return {};
  const frontmatter: Record<string, unknown> = {};
  for (const line of markdown.slice(4, end).split("\n")) {
    if (line.trim() === "") continue;
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    try {
      frontmatter[line.slice(0, separator).trim()] = JSON.parse(line.slice(separator + 1).trim()) as unknown;
    } catch {
      frontmatter[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
    }
  }
  return frontmatter;
}

export function taskAtomicityOffenders(tasks: TasksFile): string[] {
  const known = new Set(tasks.tasks.map((task) => task.id));
  const offenders: string[] = [];
  for (const task of tasks.tasks) {
    if (task.acceptanceCriteria.length === 0) offenders.push(`${task.id} lacks a done condition (acceptance criteria)`);
    const missingDependencies = [...task.dependencies, ...task.depends_on].filter((dependency) => !known.has(dependency));
    if (missingDependencies.length > 0) offenders.push(`${task.id} references unknown dependenc${missingDependencies.length === 1 ? "y" : "ies"} ${[...new Set(missingDependencies)].join(", ")}`);
  }
  return offenders;
}

export async function findTestFiles(root: string): Promise<string[]> {
  const directories = ["tests", "test", "spec", "__tests__"];
  const batches = await Promise.all(directories.map((directory) => walkTestFiles(join(root, directory), root)));
  return [...new Set(batches.flat())].sort();
}

export async function walkTestFiles(directory: string, root: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const files: string[] = [];
  for (const entry of entries) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory() && entry.name !== "node_modules") files.push(...await walkTestFiles(absolute, root));
    if (entry.isFile() && /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(entry.name)) files.push(normalizeRelative(relative(root, absolute)));
  }
  return files;
}

export function parseCoveragePercentage(raw: string): number | null {
  const patterns: RegExp[] = [
    /all files[^\n]*?\|\s*([\d.]+)\s*\|/i,
    /(?:lines|statements|branches|functions)\s*[:|]\s*([\d.]+)\s*%/i,
    /coverage[^\n%]*?([\d.]+)\s*%/i,
    /([\d.]+)\s*%\s*(?:coverage|lines|statements)/i,
    /([\d.]+)\s*%/
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(raw);
    if (match === null) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 100) return value;
  }
  return null;
}

export function normalizeRelative(value: string): string {
  return value.replace(/\\/g, "/");
}

export function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
