#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { install } from "./installer/install.js";
import { uninstall } from "./installer/uninstall.js";
import { runDoctor } from "./installer/doctor.js";

const G = "\x1b[32m";
const B = "\x1b[34m";
const Y = "\x1b[33m";
const R = "\x1b[31m";
const D = "\x1b[2m";
const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";

const __filename = fileURLToPath(import.meta.url);
void __filename;

function ok(msg: string) { console.log(`${G}[ok]${RESET} ${msg}`); }
function err(msg: string) { console.log(`${R}[x]${RESET} ${R}${msg}${RESET}`); }
function info(msg: string) { console.log(`${B}[i]${RESET} ${msg}`); }
function warn(msg: string) { console.log(`${Y}[!]${RESET} ${msg}`); }
function step(n: number, total: number, msg: string) { console.log(`${D}[${n}/${total}]${RESET} ${msg}`); }

const HYPERFLOW_DIRS = [
  ".hyperflow",
  ".hyperflow/prd",
  ".hyperflow/specs",
  ".hyperflow/questions",
  ".hyperflow/decisions",
  ".hyperflow/plans",
  ".hyperflow/verification",
];

type OpenCodeConfig = Record<string, unknown>;

function detectOpenCodeConfigPath(cwd: string, isGlobal: boolean): string | null {
  if (isGlobal) {
    const globalPath = join(homedir(), ".config", "opencode");
    for (const name of ["config.json", "config.jsonc", "opencode.json", "opencode.jsonc"]) {
      const p = join(globalPath, name);
      if (existsSync(p)) return p;
    }
    return join(globalPath, "config.json");
  }
  for (const name of ["opencode.json", "opencode.jsonc"]) {
    const p = join(cwd, name);
    if (existsSync(p)) return p;
  }
  return null;
}

function readJsonConfig(path: string): OpenCodeConfig {
  const raw = readFileSync(path, "utf8");
  const stripped = raw.replace(/\/\/.*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  return JSON.parse(stripped) as OpenCodeConfig;
}

function addPluginToConfig(configPath: string, packageName: string): { added: boolean; alreadyPresent: boolean; configPath: string } {
  let config: OpenCodeConfig = {};

  if (existsSync(configPath)) {
    try { config = readJsonConfig(configPath); } catch { config = {}; }
  } else {
    const dir = dirname(configPath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }

  const existing = (config["plugin"] as string[] | undefined) ?? [];
  if (existing.includes(packageName)) {
    return { added: false, alreadyPresent: true, configPath };
  }

  config["plugin"] = [...existing, packageName];
  writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");
  return { added: true, alreadyPresent: false, configPath };
}

function createHyperflowDirs(cwd: string): number {
  let created = 0;
  for (const dir of HYPERFLOW_DIRS) {
    const p = join(cwd, dir);
    if (!existsSync(p)) {
      mkdirSync(p, { recursive: true });
      created++;
    }
  }
  return created;
}



async function runInstall(cwd: string, isGlobal: boolean, dryRun: boolean): Promise<number> {
  const target = isGlobal ? join(homedir(), ".config", "opencode") : join(cwd, ".opencode");
  const totalSteps = 5;

  console.log();
  console.log(`${BOLD}OpenCode HyperFlow Install${RESET}`);
  console.log("=".repeat(30));
  console.log();

  step(1, totalSteps, "Copying agents, commands, skills, tools to .opencode/ ...");
  if (!dryRun) {
    const result = await install({ target: cwd, global: isGlobal });
    if (!result.ok) {
      result.errors.forEach(e => err(e));
      return 1;
    }
    ok(`Assets installed: ${result.filesInstalled} new, ${result.filesUpdated} updated → ${D}${target}${RESET}`);
  } else {
    info("Dry run — skipping asset copy");
  }

  step(2, totalSteps, "Creating .hyperflow/ artifact directories ...");
  if (!dryRun) {
    const created = createHyperflowDirs(cwd);
    ok(`Created ${created} .hyperflow/ subdirectories`);
  } else {
    info("Dry run — skipping directory creation");
  }

  step(3, totalSteps, "Registering opencode-hyperflow plugin in OpenCode config ...");
  if (!dryRun) {
    let configPath = detectOpenCodeConfigPath(cwd, isGlobal);
    if (!configPath) {
      configPath = isGlobal
        ? join(homedir(), ".config", "opencode", "config.json")
        : join(cwd, "opencode.json");
    }
    const pluginResult = addPluginToConfig(configPath, "opencode-hyperflow");
    if (pluginResult.alreadyPresent) {
      info(`Plugin already registered in ${D}${configPath}${RESET}`);
    } else {
      ok(`Plugin registered → ${D}${configPath}${RESET}`);
    }
  } else {
    info("Dry run — skipping plugin registration");
  }

  step(4, totalSteps, "Verifying installation ...");
  if (!dryRun) {
    const doctorResult = await runDoctor({ target: cwd });
    const failures = doctorResult.checks.filter(c => c.severity === "fail");
    const warnings = doctorResult.checks.filter(c => c.severity === "warn");
    if (failures.length > 0) {
      warn(`${failures.length} check(s) failed (run 'opencode-hyperflow doctor' for details)`);
    } else {
      ok(`Installation verified (${warnings.length} warnings)`);
    }
  } else {
    info("Dry run — skipping verification");
  }

  step(5, totalSteps, "Done!");
  console.log();
  console.log(`${Y}★${RESET} ${BOLD}${G}HyperFlow installed!${RESET}`);
  console.log();
  console.log(`${BOLD}Next steps:${RESET}`);
  console.log();
  console.log(`  1. Start OpenCode in your project:`);
  console.log(`     ${B}$ opencode${RESET}`);
  console.log();
  console.log(`  2. Initialize HyperFlow:`);
  console.log(`     ${B}> /hf-init${RESET}`);
  console.log();
  console.log(`  3. Load a PRD or write specs:`);
  console.log(`     ${B}> /hf-load-prd docs/product.md${RESET}`);
  console.log(`     ${B}> /hf-spec Build a multi-tenant dashboard${RESET}`);
  console.log();
  return 0;
}

async function runUninstall(cwd: string, isGlobal: boolean, removeBackups: boolean): Promise<number> {
  const target = isGlobal ? join(homedir(), ".config", "opencode") : join(cwd, ".opencode");

  console.log();
  console.log(`${BOLD}OpenCode HyperFlow Uninstall${RESET}`);
  console.log("=".repeat(30));
  console.log();

  const result = await uninstall({ target, global: isGlobal, keepBackups: !removeBackups });
  if (!result.ok) {
    result.errors.forEach(e => err(e));
    return 1;
  }
  ok(`Removed ${result.filesRemoved} file(s) from ${D}${target}${RESET}`);
  if (result.backupsKept > 0) {
    info(`${result.backupsKept} backup file(s) kept (use --remove-backups to delete them)`);
  }
  console.log();
  return 0;
}

async function runDoctorCmd(cwd: string, asJson: boolean): Promise<number> {
  const result = await runDoctor({ target: cwd });

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }

  console.log();
  console.log(`${BOLD}HyperFlow Doctor${RESET}`);
  console.log("=".repeat(30));
  console.log(`Target: ${D}${result.repoRoot}${RESET}`);
  console.log();

  for (const check of result.checks) {
    const icon = check.severity === "pass" ? `${G}✓${RESET}` : check.severity === "warn" ? `${Y}⚠${RESET}` : `${R}✗${RESET}`;
    console.log(`  ${icon} ${check.message}`);
  }

  console.log();

  if (result.ok) {
    ok("All checks passed — ready for /hf-init");
  } else {
    const fails = result.checks.filter(c => c.severity === "fail");
    err(`${fails.length} check(s) failed`);
  }

  const { agents, commands, skills, tools } = result.assetCounts;
  console.log();
  console.log(`  Assets: ${agents} agents, ${commands} commands, ${skills} skills, ${tools} tools`);

  if (result.stackStatus === "unknown" || result.stackStatus === null) {
    console.log();
    warn("Stack unknown — run /hf-init then /hf-clarify to set your stack");
  }
  console.log();

  return result.ok ? 0 : 1;
}

function printHelp(): void {
  console.log(`
opencode-hyperflow — HyperFlow installer for OpenCode

Usage:
  npx opencode-hyperflow install   [OPTIONS]
  npx opencode-hyperflow uninstall [OPTIONS]
  npx opencode-hyperflow doctor    [OPTIONS]

Commands:
  install      Copy HyperFlow assets to .opencode/ and register plugin
  uninstall    Remove HyperFlow assets from .opencode/
  doctor       Verify installation and configuration

Options:
  --global         Install to ~/.config/opencode (instead of ./.opencode)
  --dry-run        Show what would happen without making changes
  --remove-backups Delete backup files when uninstalling
  --json           Output doctor results as JSON
  -h, --help       Show this help

Examples:
  npx opencode-hyperflow install
  npx opencode-hyperflow install --global
  npx opencode-hyperflow doctor
  npx opencode-hyperflow uninstall
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? "install";

  if (args.includes("-h") || args.includes("--help")) {
    printHelp();
    process.exit(0);
  }

  const cwd = process.cwd();
  const isGlobal = args.includes("--global") || args.includes("-g");
  const dryRun = args.includes("--dry-run");
  const removeBackups = args.includes("--remove-backups");
  const asJson = args.includes("--json");

  let exitCode: number;

  switch (command) {
    case "install":
      exitCode = await runInstall(cwd, isGlobal, dryRun);
      break;
    case "uninstall":
      exitCode = await runUninstall(cwd, isGlobal, removeBackups);
      break;
    case "doctor":
      exitCode = await runDoctorCmd(cwd, asJson);
      break;
    default:
      console.error(`Unknown command: ${command}`);
      printHelp();
      exitCode = 1;
  }

  process.exit(exitCode);
}

main().catch((e: unknown) => {
  console.error("Fatal error:", e instanceof Error ? e.message : String(e));
  process.exit(1);
});
