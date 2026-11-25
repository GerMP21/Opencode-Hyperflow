import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";

import { restoreBackup } from "../core/artifacts/index.js";
import { assertNoSymlinkPath, canonicalRoot, relativeToRoot, resolveSafePath } from "./path-safety.js";

const RecoveryOperationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("created-file"), path: z.string().min(1) }).strict(),
  z.object({ type: z.literal("created-directory"), path: z.string().min(1) }).strict(),
  z.object({ type: z.literal("backup"), path: z.string().min(1), backupPath: z.string().min(1) }).strict()
]);

const RecoveryRecordSchema = z.object({
  version: z.literal(1),
  status: z.enum(["running", "rolled-back"]),
  startedAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  operations: z.array(RecoveryOperationSchema)
}).strict();

export type RecoveryOperation = z.infer<typeof RecoveryOperationSchema>;
export type RecoveryRecord = z.infer<typeof RecoveryRecordSchema>;

export class PartialInstallRecovery {
  private record: RecoveryRecord;

  constructor(readonly rootDir: string, readonly recoveryPath = join(rootDir, ".hyperflow", "install-recovery.json")) {
    const now = new Date().toISOString();
    this.record = {
      version: 1,
      status: "running",
      startedAt: now,
      updatedAt: now,
      operations: []
    };
  }

  static fromRecord(rootDir: string, record: RecoveryRecord): PartialInstallRecovery {
    const recovery = new PartialInstallRecovery(rootDir);
    recovery.record = record;
    return recovery;
  }

  async begin(dryRun: boolean): Promise<void> {
    if (dryRun) {
      return;
    }

    await mkdir(dirname(this.recoveryPath), { recursive: true });
    await this.persist();
  }

  async recordCreatedFile(path: string, dryRun: boolean): Promise<void> {
    await this.recordOperation({ type: "created-file", path: relativeToRoot(this.rootDir, path) }, dryRun);
  }

  async recordCreatedDirectory(path: string, dryRun: boolean): Promise<void> {
    await this.recordOperation({ type: "created-directory", path: relativeToRoot(this.rootDir, path) }, dryRun);
  }

  async recordBackup(path: string, backupPath: string, dryRun: boolean): Promise<void> {
    await this.recordOperation({ type: "backup", path: relativeToRoot(this.rootDir, path), backupPath: relativeToRoot(this.rootDir, backupPath) }, dryRun);
  }

  async complete(dryRun: boolean): Promise<void> {
    if (dryRun) {
      return;
    }

    await rm(this.recoveryPath, { force: true });
  }

  /** The operations recorded so far, for reporting a partial state. */
  get recorded(): readonly RecoveryOperation[] {
    return this.record.operations;
  }

  async rollback(dryRun: boolean): Promise<RecoveryOperation[]> {
    if (dryRun) {
      return [];
    }

    const rolledBack: RecoveryOperation[] = [];
    for (const operation of [...this.record.operations].reverse()) {
      if (operation.type === "backup") {
        const backupPath = resolveSafePath(this.rootDir, operation.backupPath);
        await assertNoSymlinkPath(this.rootDir, backupPath);
        await restoreBackup(backupPath);
        rolledBack.push(operation);
      }

      if (operation.type === "created-file") {
        const path = resolveSafePath(this.rootDir, operation.path);
        await assertNoSymlinkPath(this.rootDir, path);
        await rm(path, { force: true });
        rolledBack.push(operation);
      }

      if (operation.type === "created-directory") {
        const path = resolveSafePath(this.rootDir, operation.path);
        await assertNoSymlinkPath(this.rootDir, path);
        await rm(path, { recursive: true, force: true });
        rolledBack.push(operation);
      }
    }

    this.record = { ...this.record, status: "rolled-back", updatedAt: new Date().toISOString() };
    await this.persist();
    // The state is clean; a stale record would make doctor report a partial
    // install that no longer exists.
    await rm(this.recoveryPath, { force: true });
    return rolledBack;
  }

  private async recordOperation(operation: RecoveryOperation, dryRun: boolean): Promise<void> {
    if (dryRun) {
      return;
    }

    this.record = {
      ...this.record,
      updatedAt: new Date().toISOString(),
      operations: [...this.record.operations, operation]
    };
    await this.persist();
  }

  private async persist(): Promise<void> {
    await mkdir(dirname(this.recoveryPath), { recursive: true });
    await writeFile(this.recoveryPath, `${JSON.stringify(this.record, null, 2)}\n`, "utf8");
  }
}

export async function readRecoveryRecord(rootDir: string): Promise<RecoveryRecord | null> {
  const path = join(rootDir, ".hyperflow", "install-recovery.json");
  try {
    return RecoveryRecordSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return null;
    }

    throw error;
  }
}

export async function rollbackPartialInstall(rootDir: string): Promise<RecoveryOperation[]> {
  const root = await canonicalRoot(rootDir);
  const record = await readRecoveryRecord(root);
  if (record === null) {
    return [];
  }
  if (record.status === "rolled-back") {
    await rm(join(root, ".hyperflow", "install-recovery.json"), { force: true });
    return [];
  }

  return PartialInstallRecovery.fromRecord(root, record).rollback(false);
}
