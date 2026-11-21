import { describe, expect, it } from "vitest";

import {
  QualityGateSchema,
  QualityGatesSchema,
  QualityReportSchema,
  defaultGateSettings,
  gateIds,
  gateNames
} from "../../src/core/schemas/index.js";

const now = "2026-01-01T00:00:00.000Z";

describe("quality gate schema", () => {
  it("accepts a gate with and without threshold and maximum", () => {
    const minimal = QualityGateSchema.parse({
      id: "lintPasses",
      name: "Lint passes",
      status: "passed",
      command: "npm run lint",
      required: true,
      lastRunAt: now,
      details: null
    });

    expect(minimal.threshold).toBeUndefined();
    expect(minimal.maximum).toBeUndefined();

    const limited = QualityGateSchema.parse({
      id: "coverageMinimum",
      name: "Coverage minimum",
      status: "failed",
      command: "npm test -- --coverage",
      required: false,
      lastRunAt: now,
      details: "Measured coverage 70% against threshold 80%.",
      threshold: 80,
      maximum: null,
      value: 70,
      evidence: ".hyperflow/verification/coverageMinimum.log",
      durationMs: 120
    });

    expect(limited.threshold).toBe(80);
    expect(limited.value).toBe(70);
    expect(limited.evidence).toBe(".hyperflow/verification/coverageMinimum.log");
    expect(limited.durationMs).toBe(120);
  });

  it("accepts gate configuration records written before the limit fields existed", () => {
    const legacy = QualityGatesSchema.parse({
      version: 1,
      gates: [
        {
          id: "unit",
          name: "Unit tests",
          status: "pending",
          command: "npm test",
          required: true,
          lastRunAt: null,
          details: null
        }
      ]
    });

    expect(legacy.gates[0]?.id).toBe("unit");
    expect(legacy.gates[0]?.threshold).toBeUndefined();
  });

  it("carries threshold, measured value, and evidence through the quality report", () => {
    const report = QualityReportSchema.parse({
      version: 1,
      overall: "failed",
      gates: [
        {
          id: "specDrift",
          name: "Spec drift",
          status: "failed",
          command: null,
          required: true,
          lastRunAt: now,
          details: "Spec drift 1 exceeds maximum 0.",
          maximum: 0,
          value: 1,
          evidence: ".hyperflow/verification/specDrift.json",
          durationMs: 5
        }
      ],
      failures: ["specDrift: Spec drift 1 exceeds maximum 0."],
      warnings: [],
      recommendations: ["Map the drifting file."],
      logs: { specDrift: ".hyperflow/verification/specDrift.json" },
      generatedAt: now
    });

    expect(report.gates[0]?.maximum).toBe(0);
    expect(report.gates[0]?.value).toBe(1);
    expect(report.gates[0]?.evidence).toBe(".hyperflow/verification/specDrift.json");
  });

  it("declares the sixteen PRD gates with the documented defaults", () => {
    expect(gateIds).toHaveLength(16);
    expect(gateIds).toEqual([
      "stackKnown",
      "specsAtomic",
      "openQuestionsResolved",
      "planApproved",
      "tasksAtomic",
      "testsExist",
      "unitTestsPass",
      "typecheckPasses",
      "lintPasses",
      "coverageMinimum",
      "bddPasses",
      "fuzzSmokePasses",
      "ablationSensitive",
      "securityReviewPasses",
      "specDrift",
      "behaviorDriftForRefactor"
    ]);

    for (const id of gateIds) expect(gateNames[id].length).toBeGreaterThan(0);

    const optional = gateIds.filter((id) => !defaultGateSettings[id].required);
    expect(optional).toEqual(["coverageMinimum", "bddPasses"]);
    expect(defaultGateSettings.coverageMinimum.threshold).toBe(80);
    expect(defaultGateSettings.specDrift.maximum).toBe(0);
    expect(defaultGateSettings.behaviorDriftForRefactor.maximum).toBe(0);
  });
});
