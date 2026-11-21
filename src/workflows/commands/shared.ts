import { mkdir, readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, QualityGatesSchema, defaultGateSettings, gateIds, gateNames, type DecisionFrontmatter, type PlanFrontmatter, type QuestionFrontmatter, type SpecFrontmatter } from "../../core/schemas/index.js";

export function rootOf(target: string): string {
  return resolve(target);
}

export async function ensureHyperflowDirs(root: string): Promise<string[]> {
  const dirs = ["prd", "specs", "questions", "decisions", "plans", "verification"].map((name) => join(root, ".hyperflow", name));
  await Promise.all([join(root, ".hyperflow"), ...dirs].map((dir) => mkdir(dir, { recursive: true })));
  return dirs;
}

export async function writeDefaultQualityGates(root: string): Promise<string> {
  const path = join(root, ".hyperflow", "quality-gates.json");
  const gates = QualityGatesSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    gates: gateIds.map((id) => {
      const settings = defaultGateSettings[id];
      return {
        id,
        name: gateNames[id],
        status: "pending",
        command: null,
        required: settings.required,
        lastRunAt: null,
        details: null,
        threshold: settings.threshold,
        maximum: settings.maximum
      };
    })
  });
  await atomicWriteJson(path, gates);
  return path;
}

export async function writeBasicHandoff(root: string, phase = "INITIALIZED", nextAction = "Continue with hf-load-prd or hf-spec."): Promise<string> {
  const path = join(root, ".hyperflow", "handoff.md");
  await atomicWriteFile(path, [`# HyperFlow Handoff`, "", `Phase: ${phase}`, "", "## Next action", "", nextAction, ""].join("\n"));
  return path;
}

export async function listMarkdownIds(root: string, directory: "specs" | "questions" | "decisions" | "plans"): Promise<string[]> {
  const entries = await readdir(join(root, ".hyperflow", directory)).catch((error: unknown) => isFileNotFoundError(error) ? [] : Promise.reject(error));
  return entries.filter((entry) => entry.endsWith(".md") && !entry.endsWith("-comparison.md")).map((entry) => entry.slice(0, -3)).sort();
}

export async function readSpecs(root: string): Promise<Array<{ frontmatter: SpecFrontmatter; body: string; path: string }>> {
  return readArtifacts<SpecFrontmatter>(root, "specs");
}

export async function readQuestions(root: string): Promise<Array<{ frontmatter: QuestionFrontmatter; body: string; path: string }>> {
  return readArtifacts<QuestionFrontmatter>(root, "questions");
}

export async function readDecisions(root: string): Promise<Array<{ frontmatter: DecisionFrontmatter; body: string; path: string }>> {
  return readArtifacts<DecisionFrontmatter>(root, "decisions");
}

export async function readPlans(root: string): Promise<Array<{ frontmatter: PlanFrontmatter; body: string; path: string }>> {
  return readArtifacts<PlanFrontmatter>(root, "plans");
}

export async function readJsonFile<T>(path: string): Promise<T | null> {
  const raw = await readFile(path, "utf8").catch((error: unknown) => isFileNotFoundError(error) ? null : Promise.reject(error));
  return raw === null ? null : JSON.parse(raw) as T;
}

export async function requiredState(root: string) {
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state === null) throw new Error("HyperFlow is not initialized: missing .hyperflow/state.json.");
  return state;
}

async function readArtifacts<TFrontmatter>(root: string, directory: "specs" | "questions" | "decisions" | "plans"): Promise<Array<{ frontmatter: TFrontmatter; body: string; path: string }>> {
  const dir = join(root, ".hyperflow", directory);
  const entries = await readdir(dir).catch((error: unknown) => isFileNotFoundError(error) ? [] : Promise.reject(error));
  const artifacts: Array<{ frontmatter: TFrontmatter; body: string; path: string }> = [];
  for (const entry of entries.filter((name) => name.endsWith(".md") && !name.endsWith("-comparison.md")).sort()) {
    const path = join(dir, entry);
    const parsed = parseMarkdown(await readFile(path, "utf8"));
    artifacts.push({ frontmatter: parsed.frontmatter as TFrontmatter, body: parsed.body, path });
  }
  return artifacts;
}

export function parseMarkdown(markdown: string): { frontmatter: Record<string, unknown>; body: string } {
  if (!markdown.startsWith("---\n")) return { frontmatter: {}, body: markdown };
  const end = markdown.indexOf("\n---\n", 4);
  if (end === -1) return { frontmatter: {}, body: markdown };
  const frontmatter: Record<string, unknown> = {};
  for (const line of markdown.slice(4, end).split("\n")) {
    if (line.trim() === "") continue;
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    frontmatter[line.slice(0, separator).trim()] = JSON.parse(line.slice(separator + 1).trim()) as unknown;
  }
  return { frontmatter, body: markdown.slice(end + 5) };
}

export function projectName(root: string): string {
  return basename(root) || "project";
}

export function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
