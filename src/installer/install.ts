import { lstat, mkdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";

import { ArtifactRepository, createBackup } from "../core/artifacts/index.js";
import { createInitialState } from "../core/schemas/index.js";
import { decideFileConflict, type ConflictDecision } from "./conflict-policy.js";
import { renderTemplateAssets, TEMPLATE_VERSION, type TemplateAsset } from "./template-renderer.js";
import { PartialInstallRecovery, rollbackPartialInstall } from "./partial-recovery.js";

export interface InstallHyperflowOptions {
  target: string;
  force?: boolean;
  dryRun?: boolean;
  minimal?: boolean;
}

export interface InstallAction {
  type: "create" | "overwrite" | "skip" | "conflict" | "mkdir" | "create-directory" | "backup" | "rollback";
  path: string;
  reason?: string;
  backupPath?: string;
}

export interface InstallHyperflowResult {
  ok: boolean;
  target: string;
  actions: InstallAction[];
  conflicts: InstallAction[];
  errors: string[];
}

const HYPERFLOW_DIRS = [
  ".hyperflow",
  ".hyperflow/prd",
  ".hyperflow/specs",
  ".hyperflow/questions",
  ".hyperflow/decisions",
  ".hyperflow/plans",
  ".hyperflow/verification",
] as const;

const OPENCODE_DIRS = [
  ".opencode",
  ".opencode/agents",
  ".opencode/commands",
  ".opencode/skills",
  ".opencode/tools",
  ".opencode/plugins",
] as const;

export async function installHyperflow(options: InstallHyperflowOptions): Promise<InstallHyperflowResult> {
  const target = resolve(options.target);
  const force = options.force ?? false;
  const dryRun = options.dryRun ?? false;
  const minimal = options.minimal ?? false;

  const result: InstallHyperflowResult = {
    ok: true,
    target,
    actions: [],
    conflicts: [],
    errors: [],
  };

  try {
    await checkNoSymlinkedDirs(target);

    const rolledBack = await rollbackPartialInstall(target).catch(() => []);
    for (const operation of rolledBack) {
      result.actions.push({ type: "rollback", path: operation.path, reason: operation.type });
    }

    const recovery = new PartialInstallRecovery(target);
    await recovery.begin(dryRun);

    const assets = await renderTemplateAssets({ minimal });

    for (const dir of OPENCODE_DIRS) {
      const dirPath = join(target, dir);
      const dirExists = await fileExists(dirPath);
      if (!dirExists) {
        result.actions.push({ type: "create-directory", path: dirPath, reason: "missing" });
        if (!dryRun) {
          await mkdir(dirPath, { recursive: true });
          await recovery.recordCreatedDirectory(dirPath, dryRun);
        }
      }
    }

    for (const asset of assets) {
      const absPath = join(target, asset.path);
      const dir = dirname(absPath);

      if (!dryRun) {
        const dirExists = await fileExists(dir);
        if (!dirExists) {
          result.actions.push({ type: "create-directory", path: dir, reason: "missing" });
          await mkdir(dir, { recursive: true });
          await recovery.recordCreatedDirectory(dir, dryRun);
        }
      }

      const decision = await decideFileConflict({
        path: absPath,
        desiredContent: asset.content,
        desiredVersion: TEMPLATE_VERSION,
        force,
      });

      const action = decisionToAction(decision, asset);

      if (action.type === "conflict") {
        result.conflicts.push(action);
      } else {
        result.actions.push(action);
        if (!dryRun && (action.type === "create" || action.type === "overwrite")) {
          if (action.type === "overwrite") {
            const backupPath = await createBackup(absPath);
            await recovery.recordBackup(absPath, backupPath, dryRun);
            result.actions.push(action.reason === undefined ? { type: "backup", path: absPath, backupPath } : { type: "backup", path: absPath, backupPath, reason: action.reason });
          }
          await writeFile(absPath, asset.content, "utf8");
          await recovery.recordCreatedFile(absPath, dryRun);
        }
      }
    }

    for (const dir of HYPERFLOW_DIRS) {
      const dirPath = join(target, dir);
      const dirExists = await fileExists(dirPath);
      if (!dirExists) {
        result.actions.push({ type: "create-directory", path: dirPath, reason: "missing" });
        if (!dryRun) {
          await mkdir(dirPath, { recursive: true });
          await recovery.recordCreatedDirectory(dirPath, dryRun);
        }
      }
    }

    if (!dryRun) {
      const repository = new ArtifactRepository(target);
      const existing = await repository.readState().catch(() => null);
      if (existing === null) {
        const projectName = basename(target) || "project";
        const state = createInitialState(projectName);
        await repository.writeState({ ...state, project: { ...state.project, name: projectName, root: target } });
      }
    }

    if (result.conflicts.length > 0) {
      result.ok = false;
    }

    await recovery.complete(dryRun);
    return result;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (/symlink/i.test(msg)) {
      throw error;
    }
    result.errors.push(msg);
    result.ok = false;
    return result;
  }
}

async function checkNoSymlinkedDirs(target: string): Promise<void> {
  const managedDirs = [".opencode", ".hyperflow"];
  for (const dir of managedDirs) {
    const p = join(target, dir);
    const s = await lstat(p).catch(() => null);
    if (s?.isSymbolicLink()) {
      throw new Error("Refusing to install: " + dir + " is a symlink");
    }
  }
}

function decisionToAction(decision: ConflictDecision, asset: TemplateAsset): InstallAction {
  switch (decision.action) {
    case "create":
      return { type: "create", path: asset.path, reason: "missing" };
    case "overwrite":
      return { type: "overwrite", path: asset.path, reason: decision.reason };
    case "skip":
      return { type: "skip", path: asset.path, reason: decision.reason };
    case "conflict":
      return { type: "conflict", path: asset.path, reason: decision.reason };
  }
}

async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(() => true).catch(() => false);
}

export interface InstallOptions {
  target?: string;
  global?: boolean;
  dryRun?: boolean;
}

export interface InstallResult {
  ok: boolean;
  target: string;
  isGlobal: boolean;
  filesInstalled: number;
  filesUpdated: number;
  filesBackedUp: number;
  errors: string[];
}

export async function install(options: InstallOptions = {}): Promise<InstallResult> {
  const isGlobal = options.global ?? false;
  const target = options.target ?? (isGlobal ? getGlobalTarget() : getLocalTarget());

  const inner = await installHyperflow({
    target,
    force: false,
    dryRun: options.dryRun ?? false,
    minimal: false,
  });

  return {
    ok: inner.ok,
    target,
    isGlobal,
    filesInstalled: inner.actions.filter(a => a.type === "create").length,
    filesUpdated: inner.actions.filter(a => a.type === "overwrite").length,
    filesBackedUp: 0,
    errors: [
      ...inner.errors,
      ...inner.conflicts.map(c => "Conflict at " + c.path + ": " + (c.reason ?? "user file") + " (use --force to overwrite)"),
    ],
  };
}

function getLocalTarget(): string {
  return process.cwd();
}

function getGlobalTarget(): string {
  return join(homedir(), ".config", "opencode");
}
