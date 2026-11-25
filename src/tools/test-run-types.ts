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

export interface ParsedFailures {
  ok: boolean;
  summary: string;
  failures: string[];
  command: string | null;
  files: string[];
  assertions: string[];
  likelyRootCause: string | null;
  suggestedNextAction: string | null;
  setupRequired: boolean;
  truncated: boolean;
}
