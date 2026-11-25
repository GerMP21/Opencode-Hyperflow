#!/usr/bin/env node

/**
 * Release qualification.
 *
 * Runs the built package end to end against fixture projects and writes an
 * evidence file. Two properties matter more than any single check:
 *
 *  - It never writes into the repository. Every fixture lives under one
 *    temporary root that is removed afterwards, and the evidence file goes to
 *    a temporary path unless `--evidence <path>` names one. Run it through
 *    `scripts/run-release-check.mjs` (`npm run release:check`), which also
 *    compiles this file outside the tree.
 *  - It calls the real command modules with their real signatures. Each module
 *    is typed from the package's own emitted declarations, so a signature
 *    change is a compile error here instead of a silently wrong cast.
 *
 * The checks live in `scripts/release-checks/`, grouped by the release they
 * qualify. This file owns the run: fixtures, the context, evidence, and exit.
 */

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { foundationChecks } from "./release-checks/foundation.js";
import { workflowChecks } from "./release-checks/workflows.js";
import { v1Checks } from "./release-checks/v1.js";
import {
  assert,
  assertExit,
  assertJsonOk,
  errorMessage,
  independentDependencies,
  linkPackageForInstall,
  parseJson,
  run,
  snapshotDirectory,
  writeFixtureFiles
} from "./release-checks/helpers.js";
import type { Check, CheckResult, CommandResult, ReleaseContext, Status } from "./release-checks/types.js";

const root = process.env.HYPERFLOW_RELEASE_ROOT ?? findProjectRoot(dirname(fileURLToPath(import.meta.url)));
const cliPath = join(root, "dist", "cli.js");
const jsonOutput = process.argv.includes("--json");
const keepFixtures = process.argv.includes("--keep-fixtures");
const evidenceArgument = argumentValue("--evidence");
const colors = {
  pass: "\u001b[32m",
  fail: "\u001b[31m",
  skip: "\u001b[33m",
  reset: "\u001b[0m"
} as const;

let fixtureRoot = "";

async function main(): Promise<void> {
  const suiteStart = Date.now();
  fixtureRoot = await mkdtemp(join(tmpdir(), "hyperflow-release-fixtures-"));
  const evidencePath = evidenceArgument === null
    ? join(await mkdtemp(join(tmpdir(), "hyperflow-release-evidence-")), "release-check.txt")
    : resolve(evidenceArgument);
  await mkdir(dirname(evidencePath), { recursive: true });

  const context = createContext();
  const results: CheckResult[] = [];
  try {
    for (const check of checks(context)) {
      const started = Date.now();
      try {
        const details = await check.run();
        const result = { category: check.category, name: check.name, status: "pass" as const, durationMs: Date.now() - started, details };
        results.push(result);
        printResult(result);
      } catch (error) {
        const result = { category: check.category, name: check.name, status: "fail" as const, durationMs: Date.now() - started, details: errorMessage(error) };
        results.push(result);
        printResult(result);
      }
    }
  } finally {
    if (!keepFixtures) await rm(fixtureRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  const durationMs = Date.now() - suiteStart;
  await writeFile(evidencePath, renderEvidence(results, durationMs));

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify({ ok: !hasFailures(results), durationMs, evidencePath, fixtureRoot: keepFixtures ? fixtureRoot : null, results }, null, 2)}\n`);
  } else {
    process.stdout.write(`\nEvidence written to ${evidencePath}\n`);
    if (keepFixtures) process.stdout.write(`Fixtures kept at ${fixtureRoot}\n`);
    process.stdout.write(`Release check ${hasFailures(results) ? "failed" : "passed"}: ${count(results, "pass")} passed, ${count(results, "fail")} failed, ${count(results, "skip")} skipped in ${formatDuration(durationMs)}\n`);
  }

  process.exitCode = hasFailures(results) ? 1 : 0;
}

function checks(context: ReleaseContext): Check[] {
  return [...foundationChecks(context), ...workflowChecks(context), ...v1Checks(context)];
}

function createContext(): ReleaseContext {
  return {
    root,
    cliPath,
    fixtureRoot,
    fixture,
    writeFixtureFiles,
    cli,
    run,
    load,
    assert,
    assertExit,
    assertJsonOk,
    parseJson,
    snapshotDirectory,
    independentDependencies,
    linkPackageForInstall: (target: string) => linkPackageForInstall(target, root)
  };
}

async function fixture(name: string): Promise<string> {
  const path = join(fixtureRoot, name);
  await mkdir(path, { recursive: true });
  return path;
}

async function cli(args: readonly string[]): Promise<CommandResult> {
  return run(process.execPath, [cliPath, ...args], root);
}

async function load<T>(relative: string): Promise<T> {
  return (await import(pathToFileURL(join(root, "dist", relative)).href)) as T;
}

function printResult(result: CheckResult): void {
  if (jsonOutput) return;
  const color = colors[result.status];
  process.stdout.write(`${color}${result.status.toUpperCase()}${colors.reset} [${result.category}] ${result.name} (${formatDuration(result.durationMs)}) - ${result.details}\n`);
}

function renderEvidence(results: readonly CheckResult[], durationMs: number): string {
  const byCategory = new Map<string, CheckResult[]>();
  for (const result of results) byCategory.set(result.category, [...(byCategory.get(result.category) ?? []), result]);
  const lines = [
    "# Release Qualification Evidence",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Duration: ${formatDuration(durationMs)}`,
    `Test counts: ${String(count(results, "pass"))} passed, ${String(count(results, "fail"))} failed, ${String(count(results, "skip"))} skipped, ${String(results.length)} total`,
    ""
  ];
  for (const [category, categoryResults] of byCategory) {
    lines.push(`## ${category}`, "");
    for (const result of categoryResults) lines.push(`- ${result.status.toUpperCase()} ${result.name} (${formatDuration(result.durationMs)}): ${result.details}`);
    lines.push("");
  }
  lines.push("## Skipped gates", "");
  const skipped = results.filter((result) => result.status === "skip");
  if (skipped.length === 0) lines.push("- None");
  for (const result of skipped) lines.push(`- ${result.name}: ${result.details}`);
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function hasFailures(results: readonly CheckResult[]): boolean {
  return results.some((result) => result.status === "fail");
}

function count(results: readonly CheckResult[], status: Status): number {
  return results.filter((result) => result.status === status).length;
}

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(2)}s`;
}

function argumentValue(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  const value = index === -1 ? undefined : process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? null : value;
}

function findProjectRoot(start: string): string {
  let current = resolve(start);
  while (true) {
    if (existsSync(join(current, "package.json")) && existsSync(join(current, "src"))) return current;
    const parent = dirname(current);
    if (parent === current) throw new Error(`Could not locate project root from ${start}`);
    current = parent;
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`release-check failed before evidence generation: ${errorMessage(error)}\n`);
  process.exitCode = 1;
});
