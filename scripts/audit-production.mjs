#!/usr/bin/env node

/**
 * Production dependency audit.
 *
 * Fails on a high or critical advisory in a direct production dependency.
 * Advisories that arrive through an upstream package are reported with the
 * package that owns them and do not fail the gate, because this repository
 * cannot fix them.
 *
 * The gate must also run offline (`npm run verify` is used on air-gapped
 * machines and in the release check). When the registry is unreachable the
 * audit is reported as skipped; `HYPERFLOW_REQUIRE_AUDIT=1` turns that skip
 * into a failure, which is what CI and the release workflow use.
 */

import { spawnSync } from "node:child_process";

import { classifyAudit, describeFinding } from "./audit-lib.mjs";
import { npmInvocation } from "./npm-invocation.mjs";

/**
 * Advisories that cannot be fixed from this repository. Each entry must still
 * be reported by `npm audit`, otherwise it is stale and fails the gate.
 */
const ALLOWLIST = [];

const requireAudit = process.env.HYPERFLOW_REQUIRE_AUDIT === "1";
const offlineRequested =
  process.env.npm_config_offline === "true" || process.env.HYPERFLOW_AUDIT_OFFLINE === "1";

if (offlineRequested) {
  if (requireAudit) {
    process.stderr.write("Production audit cannot run offline and HYPERFLOW_REQUIRE_AUDIT=1.\n");
    process.exitCode = 1;
  } else {
    process.stdout.write("Production audit skipped (offline): npm_config_offline is set.\n");
    process.exitCode = 0;
  }
} else {
  main();
}

function runAudit() {
  const invocation = npmInvocation(["audit", "--omit=dev", "--json"]);
  const result = spawnSync(invocation.command, invocation.args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env: process.env,
    shell: invocation.shell
  });
  if (result.error !== undefined && result.error !== null) {
    return { report: null, reason: result.error.message };
  }
  const stdout = result.stdout?.trim() ?? "";
  if (stdout === "") {
    const stderr = result.stderr?.trim() ?? "";
    return { report: null, reason: stderr === "" ? "npm audit produced no output" : stderr.split("\n").slice(-1)[0] };
  }
  try {
    return { report: JSON.parse(stdout), reason: null };
  } catch (error) {
    return { report: null, reason: `npm audit output was not JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function main() {
  const { report, reason } = runAudit();

  if (report === null) {
  if (requireAudit) {
    process.stderr.write(`Production audit unavailable and HYPERFLOW_REQUIRE_AUDIT=1: ${reason}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`Production audit skipped (offline): ${reason}\n`);
    process.exitCode = 0;
  }
} else {
  const result = classifyAudit(report, ALLOWLIST);

  for (const finding of result.direct) {
    process.stderr.write(`FAIL direct production dependency: ${describeFinding(finding)}\n`);
  }
  for (const finding of result.transitive) {
    process.stdout.write(`warn upstream advisory: ${describeFinding(finding)}\n`);
  }
  for (const finding of result.allowed) {
    process.stdout.write(`allowlisted: ${describeFinding(finding)}\n`);
  }
  for (const entry of result.staleAllowlist) {
    process.stderr.write(`FAIL stale allowlist entry: ${entry.package} ${entry.advisory} is no longer reported\n`);
  }

  const counts = report.metadata?.vulnerabilities ?? {};
  process.stdout.write(
    `Production audit: ${String(result.direct.length)} direct blocking, ${String(result.transitive.length)} upstream, ` +
      `${String(counts.high ?? 0)} high and ${String(counts.critical ?? 0)} critical total.\n`
  );
  process.exitCode = result.ok ? 0 : 1;
  }
}
