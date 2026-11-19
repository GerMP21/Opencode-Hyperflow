import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { ZodType } from "zod";

import {
  DecisionFrontmatterSchema,
  PlanFrontmatterSchema,
  QuestionFrontmatterSchema,
  SpecFrontmatterSchema,
  StateSchema,
  TasksFileSchema,
  TestMapSchema,
  type State,
  type AuditEvent,
  type DecisionFrontmatter,
  type PlanFrontmatter,
  type QuestionFrontmatter,
  type SpecFrontmatter,
  type TasksFile,
  type TestMap
} from "../schemas/index.js";
import { migrateState } from "../schemas/migrations.js";
import { atomicWriteFile, atomicWriteJson } from "./atomic-writes.js";
import { appendAuditEvent as appendAuditEventToLog } from "./audit-log.js";
import { createBackup as createFileBackup, restoreBackup as restoreFileBackup } from "./backup.js";
import { allocateDeterministicId, type ArtifactIdType, validateFilenameId as filenameMatchesId } from "./id-allocation.js";
import { LightweightLock, type LockOptions, type LockRecord } from "./lock.js";

export interface ArtifactRepositoryOptions {
  lock?: LockOptions;
}

export interface MarkdownArtifact<TFrontmatter> {
  frontmatter: TFrontmatter;
  body: string;
}

type CounterBackedIdType = Exclude<ArtifactIdType, "task">;

export class ArtifactRepository {
  readonly hyperflowDir: string;
  private readonly lock: LightweightLock;

  constructor(readonly rootDir: string, options: ArtifactRepositoryOptions = {}) {
    this.hyperflowDir = join(rootDir, ".hyperflow");
    this.lock = new LightweightLock(this.path("state.lock"), options.lock);
  }

  async readState(): Promise<State | null> {
    try {
      const raw = await readFile(this.path("state.json"), "utf8");
      return migrateState(JSON.parse(raw)).state;
    } catch (error) {
      if (isFileNotFoundError(error)) {
        return null;
      }

      throw error;
    }
  }

  async writeState(state: unknown): Promise<State> {
    const parsed = migrateState(state).state;
    const alreadyLocked = this.lock.isHeld;

    if (!alreadyLocked) {
      await this.acquireLock();
    }

    try {
      await this.writeValidatedJson(this.path("state.json"), StateSchema, parsed, true);
      return parsed;
    } finally {
      if (!alreadyLocked) {
        await this.releaseLock();
      }
    }
  }

  async readSpec(id: string): Promise<MarkdownArtifact<SpecFrontmatter> | null> {
    return this.readMarkdown(this.artifactPath("spec", id), SpecFrontmatterSchema);
  }

  async writeSpec(artifact: MarkdownArtifact<SpecFrontmatter>): Promise<MarkdownArtifact<SpecFrontmatter>> {
    return this.writeMarkdownArtifact("spec", artifact, SpecFrontmatterSchema);
  }

  async readQuestion(id: string): Promise<MarkdownArtifact<QuestionFrontmatter> | null> {
    return this.readMarkdown(this.artifactPath("question", id), QuestionFrontmatterSchema);
  }

  async writeQuestion(artifact: MarkdownArtifact<QuestionFrontmatter>): Promise<MarkdownArtifact<QuestionFrontmatter>> {
    return this.writeMarkdownArtifact("question", artifact, QuestionFrontmatterSchema);
  }

  async readDecision(id: string): Promise<MarkdownArtifact<DecisionFrontmatter> | null> {
    return this.readMarkdown(this.artifactPath("decision", id), DecisionFrontmatterSchema);
  }

  async writeDecision(artifact: MarkdownArtifact<DecisionFrontmatter>): Promise<MarkdownArtifact<DecisionFrontmatter>> {
    return this.writeMarkdownArtifact("decision", artifact, DecisionFrontmatterSchema);
  }

  async readPlan(id: string): Promise<MarkdownArtifact<PlanFrontmatter> | null> {
    return this.readMarkdown(this.artifactPath("plan", id), PlanFrontmatterSchema);
  }

  async writePlan(artifact: MarkdownArtifact<PlanFrontmatter>): Promise<MarkdownArtifact<PlanFrontmatter>> {
    return this.writeMarkdownArtifact("plan", artifact, PlanFrontmatterSchema);
  }

  async readActivePlan(): Promise<MarkdownArtifact<PlanFrontmatter> | null> {
    const state = await this.readState();
    if (state?.activePlanId === null || state?.activePlanId === undefined) {
      return null;
    }

    return this.readPlan(state.activePlanId);
  }

  async regenerateActivePlan(): Promise<string | null> {
    const activePlan = await this.readActivePlan();
    if (activePlan === null) {
      return null;
    }

    const outputPath = this.path("active-plan.md");
    await this.backupIfExists(outputPath);
    await atomicWriteFile(outputPath, serializeMarkdown(activePlan.frontmatter, activePlan.body));
    return outputPath;
  }

  async readTasks(): Promise<TasksFile | null> {
    return this.readJson(this.path("tasks.json"), TasksFileSchema);
  }

  async writeTasks(tasks: unknown): Promise<TasksFile> {
    const parsed = TasksFileSchema.parse(tasks);
    assertUnique(parsed.tasks.map((task) => task.id), "task");
    await this.writeValidatedJson(this.path("tasks.json"), TasksFileSchema, parsed, true);
    return parsed;
  }

  async readTestMap(): Promise<TestMap | null> {
    return this.readJson(this.path("test-map.json"), TestMapSchema);
  }

  async writeTestMap(testMap: unknown): Promise<TestMap> {
    const parsed = TestMapSchema.parse(testMap);
    await this.writeValidatedJson(this.path("test-map.json"), TestMapSchema, parsed, true);
    return parsed;
  }

  async allocateId(type: ArtifactIdType): Promise<string> {
    if (type === "task") {
      const tasks = await this.readTasks();
      return allocateDeterministicId("task", tasks?.tasks.map((task) => task.id) ?? []);
    }

    const state = await this.readState();
    if (state === null) {
      const existingIds = await this.existingMarkdownIds(type);
      return allocateDeterministicId(type, existingIds);
    }

    const existingIds = await this.existingMarkdownIds(type);
    const id = allocateDeterministicId(type, existingIds, state.artifactCounters[type]);
    const updatedState: State = {
      ...state,
      updatedAt: new Date().toISOString(),
      artifactCounters: {
        ...state.artifactCounters,
        [type]: Number.parseInt(id.slice(id.lastIndexOf("-") + 1), 10)
      }
    };

    await this.writeState(updatedState);
    return id;
  }

  validateFilenameId(filename: string, id: string): boolean {
    return filenameMatchesId(filename, id);
  }

  async createBackup(path: string): Promise<string> {
    return createFileBackup(path);
  }

  async restoreBackup(path: string): Promise<string> {
    return restoreFileBackup(path);
  }

  async acquireLock(): Promise<LockRecord> {
    return this.lock.acquire();
  }

  async releaseLock(): Promise<void> {
    await this.lock.release();
  }

  async appendAuditEvent(event: AuditEvent): Promise<AuditEvent> {
    return appendAuditEventToLog(this.path("audit.log"), event);
  }

  private path(...segments: string[]): string {
    return join(this.hyperflowDir, ...segments);
  }

  private artifactPath(type: ArtifactIdType, id: string): string {
    switch (type) {
      case "spec":
        return this.path("specs", `${id}.md`);
      case "question":
        return this.path("questions", `${id}.md`);
      case "decision":
        return this.path("decisions", `${id}.md`);
      case "plan":
        return this.path("plans", `${id}.md`);
      case "task":
        throw new Error("Task artifacts are stored in tasks.json");
    }
  }

  private async writeMarkdownArtifact<TFrontmatter extends { id: string }>(
    type: CounterBackedIdType,
    artifact: MarkdownArtifact<TFrontmatter>,
    schema: ZodType<TFrontmatter>
  ): Promise<MarkdownArtifact<TFrontmatter>> {
    const frontmatter = schema.parse(artifact.frontmatter);
    const outputPath = this.artifactPath(type, frontmatter.id);

    if (!this.validateFilenameId(basename(outputPath), frontmatter.id)) {
      throw new Error(`Filename/id mismatch: ${basename(outputPath)} contains ${frontmatter.id}`);
    }

    await this.assertNoDuplicateMarkdownId(type, frontmatter.id, outputPath);
    await this.backupIfExists(outputPath);
    await atomicWriteFile(outputPath, serializeMarkdown(frontmatter, artifact.body));
    return { frontmatter, body: artifact.body };
  }

  private async writeValidatedJson<T>(path: string, schema: ZodType<T>, value: unknown, backupExisting: boolean): Promise<T> {
    const parsed = schema.parse(value);

    if (backupExisting) {
      await this.backupIfExists(path);
    }

    await atomicWriteJson(path, parsed);
    return parsed;
  }

  private async readJson<T>(path: string, schema: ZodType<T>): Promise<T | null> {
    try {
      const raw = await readFile(path, "utf8");
      return schema.parse(JSON.parse(raw));
    } catch (error) {
      if (isFileNotFoundError(error)) {
        return null;
      }

      throw error;
    }
  }

  private async readMarkdown<TFrontmatter>(path: string, schema: ZodType<TFrontmatter>): Promise<MarkdownArtifact<TFrontmatter> | null> {
    try {
      const raw = await readFile(path, "utf8");
      const parsed = parseMarkdown(raw);
      return {
        frontmatter: schema.parse(parsed.frontmatter),
        body: parsed.body
      };
    } catch (error) {
      if (isFileNotFoundError(error)) {
        return null;
      }

      throw error;
    }
  }

  private async backupIfExists(path: string): Promise<string | null> {
    try {
      const stats = await stat(path);
      if (!stats.isFile()) {
        return null;
      }

      return createFileBackup(path);
    } catch (error) {
      if (isFileNotFoundError(error)) {
        return null;
      }

      throw error;
    }
  }

  private async existingMarkdownIds(type: CounterBackedIdType): Promise<string[]> {
    const directory = this.artifactPath(type, "PLACEHOLDER").slice(0, -"PLACEHOLDER.md".length);

    try {
      const entries = await readdir(directory, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
        .map((entry) => entry.name.slice(0, -3));
    } catch (error) {
      if (isFileNotFoundError(error)) {
        return [];
      }

      throw error;
    }
  }

  private async assertNoDuplicateMarkdownId(type: CounterBackedIdType, id: string, targetPath: string): Promise<void> {
    const existingIds = await this.existingMarkdownIds(type);
    const duplicateCount = existingIds.filter((existingId) => existingId === id).length;

    if (duplicateCount === 0) {
      return;
    }

    try {
      const targetStats = await stat(targetPath);
      if (targetStats.isFile() && duplicateCount === 1) {
        return;
      }
    } catch (error) {
      if (!isFileNotFoundError(error)) {
        throw error;
      }
    }

    throw new Error(`Duplicate ${type} id rejected: ${id}`);
  }
}

function serializeMarkdown(frontmatter: Record<string, unknown>, body: string): string {
  const serializedFrontmatter = Object.entries(frontmatter)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join("\n");
  const normalizedBody = body.endsWith("\n") || body.length === 0 ? body : `${body}\n`;

  return `---\n${serializedFrontmatter}\n---\n${normalizedBody}`;
}

function parseMarkdown(markdown: string): { frontmatter: Record<string, unknown>; body: string } {
  if (!markdown.startsWith("---\n")) {
    throw new Error("Markdown artifact is missing frontmatter");
  }

  const end = markdown.indexOf("\n---\n", 4);
  if (end === -1) {
    throw new Error("Markdown artifact frontmatter is not closed");
  }

  const rawFrontmatter = markdown.slice(4, end);
  const body = markdown.slice(end + 5);
  const frontmatter: Record<string, unknown> = {};

  for (const line of rawFrontmatter.split("\n")) {
    if (line.trim() === "") {
      continue;
    }

    const separatorIndex = line.indexOf(":");
    if (separatorIndex === -1) {
      throw new Error(`Invalid frontmatter line: ${line}`);
    }

    const key = line.slice(0, separatorIndex).trim();
    const rawValue = line.slice(separatorIndex + 1).trim();
    frontmatter[key] = JSON.parse(rawValue);
  }

  return { frontmatter, body };
}

function assertUnique(values: readonly string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(`Duplicate ${label} id rejected: ${value}`);
    }

    seen.add(value);
  }
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
