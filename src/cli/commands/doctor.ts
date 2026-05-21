import { type DoctorResult } from "../../installer/doctor.js";

export function writeDoctorText(result: DoctorResult): void {
  const title = result.ok ? "HyperFlow doctor healthy" : "HyperFlow doctor issues found";
  process.stdout.write(`${title}\n`);
  process.stdout.write(`Repository: ${result.repoRoot}\n`);
  for (const check of result.checks) {
    const icon = check.severity === "pass" ? "✅" : check.severity === "warn" ? "⚠️" : "❌";
    process.stdout.write(`${icon} ${check.code}: ${check.message}\n`);
  }
}
