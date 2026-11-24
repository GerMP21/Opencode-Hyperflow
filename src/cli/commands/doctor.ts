import { type DoctorResult } from "../../installer/doctor.js";

export function writeDoctorText(result: DoctorResult): void {
  const title = result.ok ? "HyperFlow doctor healthy" : "HyperFlow doctor issues found";
  process.stdout.write(`${title}\n`);
  process.stdout.write(`Repository: ${result.repoRoot}\n`);
  process.stdout.write(`Plugin: ${result.plugin.id} ${result.plugin.version} (host ${result.plugin.hostContract})\n`);
  process.stdout.write(
    `Assets measured: ${formatCount(result.assetCounts.agents)} agents, ` +
      `${formatCount(result.assetCounts.commands)} commands, ` +
      `${formatCount(result.assetCounts.skills)} skills, ` +
      `${formatCount(result.assetCounts.tools)} tools, ` +
      `${formatCount(result.assetCounts.plugins)} plugin directories\n`,
  );
  if (result.agentModels.length > 0) {
    process.stdout.write("Agent models:\n");
    for (const entry of result.agentModels) {
      const edited = entry.edited ? " (edited)" : "";
      process.stdout.write(`  ${entry.agent.padEnd(20)} ${entry.model ?? "inherit"} [${entry.source}]${edited}\n`);
    }
  }
  for (const check of result.checks) {
    const icon = check.severity === "pass" ? "✅" : check.severity === "warn" ? "⚠️" : "❌";
    process.stdout.write(`${icon} ${check.code}: ${check.message}\n`);
  }
}

function formatCount(count: number | null): string {
  return count === null ? "not installed" : String(count);
}
