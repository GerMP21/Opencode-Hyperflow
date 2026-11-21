#!/usr/bin/env node

import { homedir } from "node:os";
import { join } from "node:path";

import { runDoctor } from "./installer/doctor.js";
import { installHyperflow, type InstallHyperflowResult } from "./installer/install.js";
import { uninstall } from "./installer/uninstall.js";
import { writeDoctorText } from "./cli/commands/doctor.js";
import { runExportCli } from "./cli/commands/export.js";
import { runInitCli } from "./cli/commands/init.js";
import { runMetricsCli } from "./cli/commands/metrics.js";
import { runStatusCli } from "./cli/commands/status.js";

const COMMANDS = ["install", "uninstall", "doctor", "init", "status", "export", "metrics"] as const;
const ALIASES: Record<string, (typeof COMMANDS)[number]> = {
  "hf-init": "init",
  "hf-status": "status",
  "hf-export": "export",
  "hf-metrics": "metrics",
};

const FLAG_OPTIONS = new Set(["global", "dry-run", "json", "force", "minimal", "remove-backups", "html", "help"]);
const VALUE_OPTIONS = new Set(["target", "output"]);

type OptionValue = string | boolean;
type Options = Record<string, OptionValue>;

const G = "\x1b[32m";
const B = "\x1b[34m";
const Y = "\x1b[33m";
const R = "\x1b[31m";
const D = "\x1b[2m";
const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";

function ok(message: string): void { console.log(`${G}[ok]${RESET} ${message}`); }
function error(message: string): void { console.log(`${R}[x]${RESET} ${R}${message}${RESET}`); }
function info(message: string): void { console.log(`${B}[i]${RESET} ${message}`); }
function warn(message: string): void { console.log(`${Y}[!]${RESET} ${message}`); }

function printHelp(): void {
  console.log(`
opencode-hyperflow — HyperFlow for OpenCode 2

Usage:
  npx opencode-hyperflow <command> [OPTIONS]

Commands:
  install      Install the HyperFlow agents, plugin directory and .hyperflow/ tree,
               and register the plugin in the project OpenCode configuration
  uninstall    Remove the installed agents, plugin directory and configuration
               registration; leaves .hyperflow/ state and artifacts in place
  doctor       Verify the installation, plugin registration, measured asset counts,
               and (when configured) the project's test and lint commands
  init         Create the .hyperflow/ tree, state, quality gates and handoff, and
               detect the project stack and conventions
  status       Report the current phase, active plan, current task, blockers,
               next action and installation health
  export       Write a portable JSON bundle of the workflow artifacts

Options:
  --target <path>       Project directory to operate on (default: current directory)
  --output <path>       Destination file for export (default: a sibling of the project)
  --global              Use ~/.config/opencode as the target for install/uninstall
  --dry-run             Report every path that would change, and write nothing
  --force               Overwrite user-modified managed files, keeping a backup
  --minimal             Accepted for compatibility; every install is already agents-only
  --remove-backups      Delete retained backup files during uninstall
  --json                Emit machine-readable JSON
  -h, --help            Show this help

Export format:
  A single UTF-8 JSON file:
    { format: "hyperflow-export", version: 1, generatedAt, source,
      state, artifacts: [{ path, content }], missingSections }
  The project tree is never modified. The command fails without writing a
  bundle when .hyperflow/state.json is missing.

Examples:
  npx opencode-hyperflow install
  npx opencode-hyperflow install --dry-run
  npx opencode-hyperflow doctor --json
  npx opencode-hyperflow init
  npx opencode-hyperflow status
  npx opencode-hyperflow export --output ../handoff.json
  npx opencode-hyperflow uninstall --remove-backups
`);
}

function parseArguments(argv: readonly string[]): { command: string; options: Options } {
  const positionals: string[] = [];
  const options: Options = {};

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) {
      continue;
    }
    if (argument === "-h") {
      options.help = true;
      continue;
    }
    if (argument === "-g") {
      options.global = true;
      continue;
    }
    if (argument.startsWith("--")) {
      const separator = argument.indexOf("=");
      const name = separator === -1 ? argument.slice(2) : argument.slice(2, separator);
      const inline = separator === -1 ? undefined : argument.slice(separator + 1);
      if (VALUE_OPTIONS.has(name)) {
        const value = inline ?? argv[index + 1];
        if (value === undefined) {
          throw new Error(`Option --${name} requires a value`);
        }
        if (inline === undefined) {
          index += 1;
        }
        options[name] = value;
        continue;
      }
      if (!FLAG_OPTIONS.has(name)) {
        throw new Error(`Unknown option: --${name}`);
      }
      options[name] = inline === undefined ? true : inline;
      continue;
    }
    positionals.push(argument);
  }

  const requested = positionals[0] ?? "install";
  const command = ALIASES[requested] ?? requested;
  return { command, options };
}

function targetFrom(options: Options): string {
  const explicit = options.target;
  if (typeof explicit === "string") {
    return explicit;
  }
  return options.global === true ? join(homedir(), ".config", "opencode") : process.cwd();
}

function wantsJson(options: Options): boolean {
  return options.json === true;
}

async function runInstallCommand(options: Options): Promise<number> {
  const result = await installHyperflow({
    target: targetFrom(options),
    ...(options.force === true ? { force: true } : {}),
    ...(options["dry-run"] === true ? { dryRun: true } : {}),
    ...(options.minimal === true ? { minimal: true } : {}),
  });

  if (wantsJson(options)) {
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }

  printInstallResult(result, options["dry-run"] === true);
  return result.ok ? 0 : 1;
}

function printInstallResult(result: InstallHyperflowResult, dryRun: boolean): void {
  console.log();
  console.log(`${BOLD}OpenCode HyperFlow Install${RESET}`);
  console.log("=".repeat(30));
  console.log(`Target: ${D}${result.target}${RESET}`);
  console.log();

  if (dryRun) {
    info("Dry run — no file was written.");
  }

  for (const action of result.actions) {
    const suffix = action.reason === undefined ? "" : ` (${action.reason})`;
    const backup = action.backupPath === undefined ? "" : ` → backup ${action.backupPath}`;
    console.log(`  ${action.type.padEnd(16)} ${action.path}${suffix}${backup}`);
  }

  for (const conflict of result.conflicts) {
    error(`Conflict at ${conflict.path}: ${conflict.reason ?? "user file"} (use --force to overwrite)`);
  }
  for (const message of result.errors) {
    error(message);
  }

  console.log();
  if (result.ok) {
    ok(dryRun ? "Install plan is valid; nothing was written." : "HyperFlow installed.");
  } else {
    error("Installation did not complete.");
  }
  console.log();
  if (!dryRun && result.ok) {
    console.log(`${BOLD}Next steps:${RESET}`);
    console.log("  1. Start OpenCode in your project.");
    console.log(`  2. Initialize HyperFlow: ${B}> /hf-init${RESET}`);
    console.log(`  3. Load a PRD or write specs: ${B}> /hf-load-prd <path>${RESET}`);
    console.log();
  }
}

async function runUninstallCommand(options: Options): Promise<number> {
  const result = await uninstall({
    target: targetFrom(options),
    keepBackups: options["remove-backups"] !== true,
  });

  if (wantsJson(options)) {
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }

  console.log();
  console.log(`${BOLD}OpenCode HyperFlow Uninstall${RESET}`);
  console.log("=".repeat(30));
  for (const path of result.removedPaths) {
    console.log(`  removed          ${path}`);
  }
  for (const path of result.preservedPaths) {
    warn(`preserved user-modified file ${path}`);
  }
  if (result.configRemoved > 0) {
    ok(`Removed ${String(result.configRemoved)} plugin registration(s) from the OpenCode configuration.`);
  }
  if (result.backupsKept > 0) {
    info(`${String(result.backupsKept)} backup file(s) kept (use --remove-backups to delete them)`);
  }
  ok(`Removed ${String(result.filesRemoved)} file(s) from ${D}${result.target}${RESET}; .hyperflow/ state was left in place.`);
  console.log();
  return result.ok ? 0 : 1;
}

async function runDoctorCommand(options: Options): Promise<number> {
  const result = await runDoctor({ target: targetFrom(options) });

  if (wantsJson(options)) {
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }

  console.log();
  console.log(`${BOLD}HyperFlow Doctor${RESET}`);
  console.log("=".repeat(30));
  console.log(`Target: ${D}${result.repoRoot}${RESET}`);
  console.log();
  writeDoctorText(result);
  console.log();
  const failures = result.checks.filter((check) => check.severity === "fail");
  if (failures.length > 0) {
    error(`${String(failures.length)} check(s) failed`);
  } else {
    ok("All required checks passed.");
  }
  console.log();
  return result.ok ? 0 : 1;
}

async function runInitCommand(options: Options): Promise<number> {
  const result = await runInitCli({ target: targetFrom(options) });

  if (wantsJson(options)) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  console.log();
  console.log(`${BOLD}HyperFlow Init${RESET}`);
  console.log("=".repeat(30));
  if (result.alreadyInitialized) {
    info("Initialization already completed; existing state and artifacts were left untouched.");
  } else {
    ok(`Created ${String(result.createdDirectories.length)} .hyperflow/ director${result.createdDirectories.length === 1 ? "y" : "ies"}.`);
    ok(`Stack status: ${result.stack.status}${result.stack.packageManager === null ? "" : ` (${result.stack.packageManager})`}`);
    if (result.stack.languages.length > 0 || result.stack.frameworks.length > 0) {
      console.log(`     languages: ${result.stack.languages.join(", ") || "none"}`);
      console.log(`     frameworks: ${result.stack.frameworks.join(", ") || "none"}`);
    }
  }
  if (result.question !== null) {
    warn(`No stack was detectable; recorded ${result.question.id} at ${result.question.path}.`);
  }
  console.log(`Next action: ${result.nextAction}`);
  console.log();
  return 0;
}

async function runStatusCommand(options: Options): Promise<number> {
  const result = await runStatusCli({ target: targetFrom(options) });

  if (wantsJson(options)) {
    console.log(JSON.stringify(result, null, 2));
    return result.exitCode;
  }

  console.log();
  console.log(`${BOLD}HyperFlow Status${RESET}`);
  console.log("=".repeat(30));
  if (!result.installed) {
    warn(result.blockingReasons[0] ?? "HyperFlow is not installed.");
  } else {
    console.log(`Phase: ${result.phase ?? "unknown"}`);
    console.log(`Active plan: ${result.activePlanId ?? "none"}`);
    console.log(`Current task: ${result.currentTask === null ? "none" : `${result.currentTask.id} — ${result.currentTask.title} (${result.currentTask.status})`}`);
    console.log(`Installation: ${String(result.installation.agents)} agent(s), plugin ${result.installation.pluginRegistered ? "registered" : "not registered"}`);
    if (result.blockingReasons.length > 0) {
      warn("Blockers:");
      for (const blocker of result.blockingReasons) {
        console.log(`  - ${blocker}`);
      }
    } else {
      ok("No blockers.");
    }
    console.log(`Next action: ${result.nextAction}`);
  }
  console.log();
  return result.exitCode;
}

async function runMetricsCommand(options: Options): Promise<number> {
  return runMetricsCli({ target: targetFrom(options), html: options.html === true, json: options.json === true });
}

async function runExportCommand(options: Options): Promise<number> {
  const output = options.output;
  const result = await runExportCli({
    target: targetFrom(options),
    ...(typeof output === "string" ? { output } : {}),
  });

  if (wantsJson(options)) {
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }

  if (!result.ok) {
    error(result.error ?? "Export failed.");
    return 1;
  }

  ok(`Wrote ${String(result.artifacts.length)} artifact(s) to ${D}${result.outputPath ?? "?"}${RESET}`);
  if (result.missing.length > 0) {
    warn(`Sections not present yet: ${result.missing.join(", ")}`);
  }
  return 0;
}

async function main(): Promise<void> {
  let command: string;
  let options: Options;
  try {
    const parsed = parseArguments(process.argv.slice(2));
    command = parsed.command;
    options = parsed.options;
  } catch (parseError) {
    console.error(parseError instanceof Error ? parseError.message : String(parseError));
    printHelp();
    process.exit(2);
  }

  if (options.help === true) {
    printHelp();
    process.exit(0);
  }

  if (!(COMMANDS as readonly string[]).includes(command)) {
    console.error(`Unknown command: ${command}`);
    console.error(`Available commands: ${COMMANDS.join(", ")}`);
    printHelp();
    process.exit(1);
  }

  let exitCode: number;
  switch (command) {
    case "install":
      exitCode = await runInstallCommand(options);
      break;
    case "uninstall":
      exitCode = await runUninstallCommand(options);
      break;
    case "doctor":
      exitCode = await runDoctorCommand(options);
      break;
    case "init":
      exitCode = await runInitCommand(options);
      break;
    case "status":
      exitCode = await runStatusCommand(options);
      break;
    case "export":
      exitCode = await runExportCommand(options);
      break;
    case "metrics":
      exitCode = await runMetricsCommand(options);
      break;
    default:
      exitCode = 1;
  }

  process.exit(exitCode);
}

main().catch((caught: unknown) => {
  console.error("Fatal error:", caught instanceof Error ? caught.message : String(caught));
  process.exit(1);
});
