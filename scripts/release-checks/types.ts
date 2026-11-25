export type Status = "pass" | "fail" | "skip";

export interface CheckResult {
  readonly category: string;
  readonly name: string;
  readonly status: Status;
  readonly durationMs: number;
  readonly details: string;
}

export interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
}

export interface StackMatrixEntry {
  readonly name: string;
  readonly directory: string;
  readonly files: Record<string, string>;
  readonly expectedLanguages: readonly string[];
  readonly expectedTestRunners: readonly string[];
}

export interface Check {
  readonly category: string;
  readonly name: string;
  readonly run: () => Promise<string>;
}

/** Everything a check needs from the runner: paths, process helpers, assertions. */
export interface ReleaseContext {
  readonly root: string;
  readonly cliPath: string;
  readonly fixtureRoot: string;
  fixture(name: string): Promise<string>;
  writeFixtureFiles(target: string, files: Record<string, string>): Promise<void>;
  cli(args: readonly string[]): Promise<CommandResult>;
  run(command: string, args: readonly string[], cwd: string): Promise<CommandResult>;
  load<T>(relative: string): Promise<T>;
  assert(condition: unknown, message: string): asserts condition;
  assertExit(result: CommandResult, expected: number, label: string): void;
  assertJsonOk(result: CommandResult, expected: boolean, label: string): void;
  parseJson(text: string): unknown;
  snapshotDirectory(target: string): Promise<string>;
  independentDependencies(target: string): Promise<Record<string, string[]>>;
  linkPackageForInstall(target: string): Promise<void>;
}
