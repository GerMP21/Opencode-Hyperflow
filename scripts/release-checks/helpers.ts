import { spawn } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { npmInvocation } from "../npm-invocation.mjs";
import type { CommandResult } from "./types.js";

export async function run(command: string, args: readonly string[], cwd: string): Promise<CommandResult> {
  const started = Date.now();
  const invocation = command === "npm" ? npmInvocation(args) : { command, args: [...args], shell: false };
  return new Promise((resolveResult, reject) => {
    const child = spawn(invocation.command, invocation.args, { cwd, env: process.env, windowsHide: true, shell: invocation.shell });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) =>
      resolveResult({
        code: code ?? 1,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        durationMs: Date.now() - started
      })
    );
  });
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`Failed to parse JSON output: ${errorMessage(error)}\n${text}`);
  }
}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export async function assertExists(path: string): Promise<void> {
  try {
    await readFile(path);
  } catch {
    throw new Error(`Expected file to exist: ${path}`);
  }
}

export function assertExit(result: CommandResult, expected: number, label: string): void {
  assert(result.code === expected, `${label} exited ${String(result.code)}; stdout=${result.stdout}; stderr=${result.stderr}`);
}

export function assertJsonOk(result: CommandResult, expected: boolean, label: string): void {
  const payload = parseJson(result.stdout) as { ok?: boolean };
  assert(payload.ok === expected, `${label} expected ok=${String(expected)} but got ${String(payload.ok)}. stdout=${result.stdout} stderr=${result.stderr}`);
  assert(expected ? result.code === 0 : result.code !== 0, `${label} exit code mismatch: ${String(result.code)}.`);
}

export async function writeFixtureFiles(target: string, files: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([relative, content]) => {
      const path = join(target, relative);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    })
  );
}

export async function snapshotDirectory(target: string): Promise<string> {
  return JSON.stringify(await snapshotEntries(target, ""));
}

async function snapshotEntries(rootDir: string, relativeDir: string): Promise<Array<{ path: string; kind: "file"; content: string }>> {
  const currentDir = join(rootDir, relativeDir);
  const entries = await readdir(currentDir, { withFileTypes: true });
  const snapshots: Array<{ path: string; kind: "file"; content: string }> = [];
  for (const entry of entries) {
    const relativeEntry = join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      snapshots.push(...(await snapshotEntries(rootDir, relativeEntry)));
      continue;
    }
    if (entry.isFile()) snapshots.push({ path: relativeEntry, kind: "file", content: await readFile(join(rootDir, relativeEntry), "utf8") });
  }
  return snapshots;
}

export async function clearMissingDependencies(target: string): Promise<void> {
  const testMapPath = join(target, ".hyperflow", "test-map.json");
  try {
    await readFile(testMapPath);
  } catch {
    return;
  }
  const testMap = JSON.parse(await readFile(testMapPath, "utf8")) as Record<string, unknown>;
  await writeFile(testMapPath, `${JSON.stringify({ ...testMap, missingDependencies: [] }, null, 2)}\n`);
}

export async function independentDependencies(target: string): Promise<Record<string, string[]>> {
  const directory = join(target, ".hyperflow", "specs");
  const files = (await readdir(directory).catch(() => [] as string[])).filter((file) => file.endsWith(".md")).sort();
  return Object.fromEntries(files.map((file) => [file.slice(0, -3), []]));
}

export async function linkPackageForInstall(target: string, root: string): Promise<void> {
  const destination = join(target, "node_modules", "opencode-hyperflow");
  await mkdir(dirname(destination), { recursive: true });
  try {
    await symlink(root, destination, "dir");
  } catch {
    // Windows runners cannot always create directory symlinks. The installer
    // only needs the manifest and the built tree, so copy those instead.
    await mkdir(destination, { recursive: true });
    for (const entry of ["package.json", "dist"]) {
      await cp(join(root, entry), join(destination, entry), { recursive: true });
    }
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function relativeFiles(directory: string, relative = ""): Promise<string[]> {
  const entries = await readdir(join(directory, relative), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const next = relative === "" ? entry.name : join(relative, entry.name);
    if (entry.isDirectory()) files.push(...(await relativeFiles(directory, next)));
    else if (entry.isFile()) files.push(next.split("\\").join("/"));
  }
  return files.sort();
}

export { rm };