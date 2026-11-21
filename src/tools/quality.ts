import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { z } from "zod";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type QualityGate } from "../core/schemas/index.js";
import { hf_detect_behavior_drift, hf_detect_spec_drift } from "./drift.js";

const QualityCategorySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  earned: z.number().int().min(0),
  possible: z.number().int().min(1),
  status: z.enum(["passed", "warning", "failed", "setup-required"]),
  evidence: z.array(z.string().min(1)),
  rationale: z.string().min(1)
}).strict();

const QualityScoreSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  overall: z.number().int().min(0).max(100),
  categories: z.array(QualityCategorySchema),
  evidence: z.array(z.string().min(1)),
  warnings: z.array(z.string().min(1)),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type QualityScore = z.infer<typeof QualityScoreSchema>;

export interface ScoreQualityOptions { targetDir: string; }

export async function hf_score_quality(options: ScoreQualityOptions): Promise<{ ok: boolean; path: string; score: QualityScore }> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const report = await readQualityReport(root);
  const fuzz = await readJson(join(root, ".hyperflow", "fuzz", "latest.json"));
  const ablation = await readJson(join(root, ".hyperflow", "ablation", "latest.json"));
  const specDrift = await hf_detect_spec_drift({ targetDir: root });
  const behaviorDrift = await hf_detect_behavior_drift({ targetDir: root });
  const tasks = await repository.readTasks();
  const gates = report?.gates ?? [];
  const categories = [
    category("spec-compliance", "Spec compliance", specDrift.ok && (tasks?.tasks.every((task) => task.specIds.length > 0) ?? false), [specDrift.path, ".hyperflow/tasks.json"], specDrift.ok ? "Every scanned implementation/test/contract file is mapped to a spec-linked task." : "Spec drift report found unmapped files or tasks."),
    gateCategory("test-quality", "Test quality", gates.filter((gate) => ["testsExist", "unitTestsPass", "bddPasses"].includes(gate.id)), ".hyperflow/quality-report.json"),
    gateCategory("coverage", "Coverage", gates.filter((gate) => gate.id === "coverageMinimum"), ".hyperflow/quality-report.json"),
    gateCategory("security", "Security", gates.filter((gate) => /security|audit/i.test(gate.id)), ".hyperflow/verification/securityReviewPasses.json"),
    gateCategory("maintainability", "Maintainability", gates.filter((gate) => ["lintPasses", "typecheckPasses"].includes(gate.id)), ".hyperflow/quality-report.json"),
    category("fuzz-resilience", "Fuzz resilience", objectStatus(fuzz) === "passed", [".hyperflow/fuzz/latest.json"], fuzz === null ? "No fuzz evidence recorded." : `Fuzz status: ${objectStatus(fuzz)}.`),
    category("ablation-sensitivity", "Ablation sensitivity", objectStatus(ablation) === "sensitive", [".hyperflow/ablation/latest.json"], ablation === null ? "No ablation evidence recorded." : `Ablation status: ${objectStatus(ablation)}.`),
    category("behavior-drift", "Behavior drift", behaviorDrift.ok, [behaviorDrift.path], behaviorDrift.ok ? "No unapproved behavior drift detected." : "Unapproved behavior drift detected.")
  ];
  const possible = categories.reduce((sum, item) => sum + item.possible, 0);
  const earned = categories.reduce((sum, item) => sum + item.earned, 0);
  const score = QualityScoreSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    overall: Math.round((earned / possible) * 100),
    categories,
    evidence: [...new Set(categories.flatMap((item) => item.evidence))],
    warnings: categories.filter((item) => item.status !== "passed").map((item) => `${item.label}: ${item.rationale}`),
    generatedAt: new Date().toISOString()
  });
  const path = join(root, ".hyperflow", "quality-score.json");
  await atomicWriteJson(path, score);
  return { ok: score.warnings.length === 0, path, score };
}

function gateCategory(id: string, label: string, gates: QualityGate[], evidencePath: string): z.infer<typeof QualityCategorySchema> {
  if (gates.length === 0) return category(id, label, false, [evidencePath], "No configured gate evidence exists.", "setup-required");
  const failed = gates.filter((gate) => gate.status === "failed");
  const setup = gates.filter((gate) => gate.status === "setup-required" || gate.status === "skipped");
  const passed = gates.filter((gate) => gate.status === "passed");
  const earned = passed.length;
  const status = failed.length > 0 ? "failed" : setup.length > 0 ? "warning" : "passed";
  return { id, label, earned, possible: gates.length, status, evidence: [evidencePath, ...gates.map((gate) => gate.details ?? "").filter((detail) => detail.includes("Evidence:"))], rationale: `${passed.length}/${gates.length} gate(s) passed.` };
}

function category(id: string, label: string, passed: boolean, evidence: string[], rationale: string, override?: z.infer<typeof QualityCategorySchema>["status"]): z.infer<typeof QualityCategorySchema> {
  return { id, label, earned: passed ? 1 : 0, possible: 1, status: override ?? (passed ? "passed" : "failed"), evidence, rationale };
}

async function readQualityReport(root: string): Promise<{ gates: QualityGate[] } | null> {
  return readJson(join(root, ".hyperflow", "quality-report.json")) as Promise<{ gates: QualityGate[] } | null>;
}

async function readJson(path: string): Promise<unknown | null> {
  const raw = await readFile(path, "utf8").catch((error: unknown) => isFileNotFoundError(error) ? null : Promise.reject(error));
  return raw === null ? null : JSON.parse(raw) as unknown;
}

function objectStatus(value: unknown): string | null {
  return typeof value === "object" && value !== null && "status" in value && typeof value.status === "string" ? value.status : null;
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
