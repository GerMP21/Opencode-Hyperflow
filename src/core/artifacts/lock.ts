import { open, readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";

export interface LockOptions {
  timeoutMs?: number;
  retryDelayMs?: number;
}

export interface LockRecord {
  pid: number;
  token: string;
  acquiredAt: string;
  expiresAt: string;
}

export class LightweightLock {
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  private owner: LockRecord | null = null;

  constructor(private readonly path: string, options: LockOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.retryDelayMs = options.retryDelayMs ?? 25;
  }

  get isHeld(): boolean {
    return this.owner !== null;
  }

  async acquire(): Promise<LockRecord> {
    if (this.owner !== null) {
      return this.owner;
    }

    const deadline = Date.now() + this.timeoutMs;

    while (true) {
      const now = Date.now();
      const record: LockRecord = {
        pid: process.pid,
        token: randomUUID(),
        acquiredAt: new Date(now).toISOString(),
        expiresAt: new Date(now + this.timeoutMs).toISOString()
      };

      try {
        await mkdir(dirname(this.path), { recursive: true });
        const handle = await open(this.path, "wx");
        await handle.writeFile(`${JSON.stringify(record)}\n`, "utf8");
        await handle.close();
        this.owner = record;
        return record;
      } catch (error) {
        if (!isFileExistsError(error)) {
          throw error;
        }

        if (now >= deadline) {
          throw new Error(`Timed out acquiring HyperFlow lock: ${this.path}`);
        }

        if (await this.removeIfExpired(now)) {
          continue;
        }

        await delay(this.retryDelayMs);
      }
    }
  }

  async release(): Promise<void> {
    if (this.owner === null) {
      return;
    }

    const owner = this.owner;
    this.owner = null;

    try {
      const existing = JSON.parse(await readFile(this.path, "utf8")) as Partial<LockRecord>;
      if (existing.token !== owner.token || existing.pid !== owner.pid) {
        throw new Error(`Cannot release lock not owned by this process: ${this.path}`);
      }
    } catch (error) {
      if (isFileNotFoundError(error)) {
        return;
      }

      throw error;
    }

    await rm(this.path, { force: true });
  }

  private async removeIfExpired(now: number): Promise<boolean> {
    try {
      const raw = await readFile(this.path, "utf8");
      const existing = JSON.parse(raw) as Partial<LockRecord>;
      if (existing.pid === process.pid) {
        return false;
      }
      const expiresAt = typeof existing.expiresAt === "string" ? Date.parse(existing.expiresAt) : Number.NaN;

      if (Number.isNaN(expiresAt) || expiresAt > now) {
        return false;
      }

      await rm(this.path, { force: true });
      return true;
    } catch (error) {
      if (isFileNotFoundError(error)) {
        return true;
      }

      if (error instanceof SyntaxError) {
        await rm(this.path, { force: true });
        return true;
      }

      throw error;
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isFileExistsError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "EEXIST";
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
