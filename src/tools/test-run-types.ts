export interface RunTestsOptions {
  targetDir: string;
  command: string;
  timeoutMs?: number;
  logName?: string;
}

export interface TestRunResult {
  ok: boolean;
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
  logPath: string | null;
  /** True when the command was refused before spawning, because it deploys. */
  refused?: boolean;
  reason?: string | null;
}
