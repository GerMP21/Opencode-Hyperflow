import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { z } from "zod";

import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION } from "../core/schemas/index.js";

const SecurityFindingSchema = z.object({
  area: z.enum(["auth", "payment", "tenant", "file", "secret", "network"]),
  severity: z.enum(["pass", "warning", "fail"]),
  path: z.string().min(1),
  message: z.string().min(1)
}).strict();

const SecurityAuditSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  status: z.enum(["passed", "failed", "skipped"]),
  required: z.boolean(),
  reviewedPaths: z.array(z.string().min(1)),
  findings: z.array(SecurityFindingSchema),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type SecurityFinding = z.infer<typeof SecurityFindingSchema>;
export type SecurityAudit = z.infer<typeof SecurityAuditSchema>;

export interface SecurityAuditOptions {
  targetDir: string;
  paths?: string[];
}

export interface SecurityAuditResult {
  ok: boolean;
  path: string;
  markdownPath: string;
  audit: SecurityAudit;
}

export async function hf_security_audit(options: SecurityAuditOptions): Promise<SecurityAuditResult> {
  const root = resolve(options.targetDir);
  const reviewedPaths = unique(options.paths ?? await changedPaths(root));
  const sensitive = reviewedPaths.filter((path) => sensitiveArea(path) !== null);
  const findings = await Promise.all(sensitive.map((path) => findingFor(root, path)));
  const status = findings.some((finding) => finding.severity === "fail") ? "failed" : "passed";
  const audit = SecurityAuditSchema.parse({ version: CURRENT_SCHEMA_VERSION, status: sensitive.length === 0 ? "skipped" : status, required: sensitive.length > 0, reviewedPaths: sensitive, findings, generatedAt: new Date().toISOString() });
  const path = join(root, ".hyperflow", "verification", "security-audit.json");
  const markdownPath = join(root, ".hyperflow", "verification", "security-audit.md");
  await atomicWriteJson(path, audit);
  await atomicWriteFile(markdownPath, renderSecurityAudit(audit));
  return { ok: audit.status !== "failed", path, markdownPath, audit };
}

async function changedPaths(root: string): Promise<string[]> {
  const repository = new ArtifactRepository(root);
  const tasks = await repository.readTasks();
  return tasks?.tasks.flatMap((task) => [...task.filesLikelyTouched, ...task.files]) ?? [];
}

async function findingFor(root: string, path: string): Promise<SecurityFinding> {
  const area = sensitiveArea(path);
  if (area === null) throw new Error(`Path is not security-sensitive: ${path}`);
  const content = await readFile(join(root, path), "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return "";
    throw error;
  });
  if (/AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|password\s*=\s*["'][^"']+["']|secret\s*=\s*["'][^"']+["']/i.test(content)) {
    return { area, severity: "fail", path, message: "Potential hardcoded credential or private key detected." };
  }
  if (/eval\(|new Function\(|http:\/\//i.test(content)) {
    return { area, severity: "warning", path, message: "Security-sensitive path contains dynamic execution or plaintext network usage that needs human review." };
  }
  return { area, severity: "pass", path, message: "Security-sensitive path was reviewed with no blocking pattern detected." };
}

function sensitiveArea(path: string): SecurityFinding["area"] | null {
  if (/auth|session|permission|token/i.test(path)) return "auth";
  if (/payment|billing|stripe|checkout/i.test(path)) return "payment";
  if (/tenant|workspace|organization|org/i.test(path)) return "tenant";
  if (/upload|download|file|filesystem|fs\b/i.test(path)) return "file";
  if (/secret|credential|password|env/i.test(path)) return "secret";
  if (/network|http|api|webhook|request/i.test(path)) return "network";
  return null;
}

function renderSecurityAudit(audit: SecurityAudit): string {
  return [
    "# HyperFlow Security Audit",
    "",
    `Generated: ${audit.generatedAt}`,
    `Status: ${audit.status}`,
    `Required: ${audit.required ? "yes" : "no"}`,
    "",
    "## Reviewed paths",
    "",
    ...(audit.reviewedPaths.length === 0 ? ["- None; no auth/payment/tenant/file/secret/network paths were detected."] : audit.reviewedPaths.map((path) => `- ${path}`)),
    "",
    "## Findings",
    "",
    ...(audit.findings.length === 0 ? ["- No mandatory security review findings."] : audit.findings.map((finding) => `- ${finding.severity.toUpperCase()} ${finding.area} ${finding.path}: ${finding.message}`))
  ].join("\n");
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim() !== ""))];
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
