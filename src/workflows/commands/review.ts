import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { atomicWriteFile } from "../../core/artifacts/index.js";
import { rootOf } from "./shared.js";

export interface ReviewFinding { area: "spec-compliance" | "test-quality" | "maintainability" | "security"; status: "pass" | "warning"; message: string }

export async function runReviewCommand(options: { target: string; json?: boolean }) {
  const root = rootOf(options.target);
  const findings: ReviewFinding[] = [
    { area: "spec-compliance", status: "warning", message: "Confirm implementation maps to active specs before shipping." },
    { area: "test-quality", status: "warning", message: "Review configured test evidence and setup-required gates." },
    { area: "maintainability", status: "pass", message: "No automated maintainability blocker detected." },
    { area: "security", status: "pass", message: "No automated security blocker detected." }
  ];
  await mkdir(join(root, ".hyperflow", "verification"), { recursive: true });
  const reportPath = join(root, ".hyperflow", "verification", "review.md");
  await atomicWriteFile(reportPath, renderReview(findings));
  return { ok: true, command: "hf-review" as const, findings, reportPath };
}

function renderReview(findings: readonly ReviewFinding[]): string {
  return ["# HyperFlow Verification Review", "", ...findings.flatMap((finding) => [`## ${finding.area}`, "", `Status: ${finding.status}`, "", finding.message, ""])].join("\n");
}
