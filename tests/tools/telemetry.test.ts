import { appendFile, mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { hf_collect_metrics, hf_report_metrics, readAuditEvents, readAuditStore, renderHtmlReport } from "../../src/tools/telemetry.js";

function event(index: number, event: string, phase: string, occurredAt: string, details: Record<string, unknown> = {}) {
  return {
    id: `EVENT-${String(index).padStart(4, "0")}`,
    runId: null,
    event,
    phase,
    occurredAt,
    actor: "system",
    details,
  };
}

async function fixture(events: unknown[], gates: unknown[] = []): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-telemetry-"));
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  await writeFile(
    join(root, ".hyperflow", "state.json"),
    JSON.stringify({
      version: 1,
      phase: "VERIFIED",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T01:00:00.000Z",
      project: {
        name: "fixture",
        root: ".",
        languages: ["TypeScript"],
        frameworks: [],
        packageManager: "npm",
        testRunners: ["Vitest"],
        linters: [],
        typecheck: "tsc",
        ci: null,
        stackStatus: "selected",
      },
      activePlanId: null,
      currentTaskId: null,
      approvals: {
        specsApproved: true,
        planApproved: true,
        dependenciesApproved: [],
        records: [
          { id: "APR-0001", kind: "specs", status: "approved", requestedAt: "2026-01-01T00:10:00.000Z", resolvedAt: "2026-01-01T00:11:00.000Z", reason: null, relatedArtifacts: [] },
          { id: "APR-0002", kind: "dependency", status: "rejected", requestedAt: "2026-01-01T00:20:00.000Z", resolvedAt: "2026-01-01T00:21:00.000Z", reason: "no", relatedArtifacts: [] },
        ],
      },
      artifactCounters: { spec: 1, question: 0, decision: 0, plan: 1 },
      gates: {},
      metrics: { tasksCompleted: 2, repairLoops: 1, fuzzRuns: 1, ablationRuns: 1, planVersions: 1 },
    }),
    "utf8",
  );
  if (events.length > 0) {
    await writeFile(join(root, ".hyperflow", "audit.log"), events.map((item) => JSON.stringify(item)).join("\n") + "\n", "utf8");
  }
  if (gates.length > 0) {
    await writeFile(join(root, ".hyperflow", "quality-report.json"), JSON.stringify({ overall: "passed", gates }), "utf8");
  }
  return root;
}

describe("telemetry capture", () => {
  it("reads an append-only trail and skips a truncated final record", async () => {
    const root = await fixture([
      event(1, "command.hf-init", "INITIALIZED", "2026-01-01T00:00:00.000Z"),
      event(2, "command.hf-plan", "PLAN_CONFIRMED", "2026-01-01T00:30:00.000Z"),
    ]);
    // Simulate an interrupted append: a half-written line at the end.
    await appendFile(join(root, ".hyperflow", "audit.log"), '{"id":"EVENT-0003","event":"comm', "utf8");

    const events = await readAuditEvents(root);

    expect(events.map((item) => item.id)).toEqual(["EVENT-0001", "EVENT-0002"]);
    // A record written before the version field existed reads as version 1.
    expect(events.every((item) => item.version === 1)).toBe(true);
  });

  it("counts unreadable, unattributable, and unsupported records as exclusions", async () => {
    const root = await fixture([
      event(1, "command.hf-init", "INITIALIZED", "2026-01-01T00:00:00.000Z"),
      { ...event(2, "command.hf-plan", "PLAN_CONFIRMED", "2026-01-01T00:30:00.000Z"), version: 2 },
      event(3, "command.hf-plan", "NOT_A_PHASE", "2026-01-01T01:00:00.000Z")
    ]);
    await appendFile(join(root, ".hyperflow", "audit.log"), "{not json}\n", "utf8");

    const store = await readAuditStore(root);

    expect(store.events.map((item) => item.id)).toEqual(["EVENT-0001"]);
    expect(store.excluded).toEqual({
      total: 3,
      byReason: { unattributable: 1, unreadable: 1, unsupported: 1 }
    });

    const { summary } = await hf_collect_metrics({ targetDir: root });
    expect(summary.excluded.total).toBe(3);
    expect(summary.excluded.byReason.unsupported).toBe(1);
  });

  it("reports absence rather than zero when no events were recorded", async () => {
    const root = await fixture([]);
    const { summary } = await hf_collect_metrics({ targetDir: root });

    expect(summary.counters.events).toBe(0);
    const speed = summary.questions.speed.find((measure) => measure.name === "time between phases");
    expect(speed?.value).toBeNull();
    expect(speed?.reason).toBeTruthy();
    expect(summary.unavailable.length).toBeGreaterThan(0);
  });
});

describe("static report", () => {
  it("shows the exclusion counts by reason", async () => {
    const root = await fixture([]);
    const { summary } = await hf_collect_metrics({ targetDir: root });

    const html = renderHtmlReport({ ...summary, excluded: { total: 3, byReason: { unattributable: 1, unreadable: 1, unsupported: 1 } } });

    expect(html).toContain("3 observation(s) excluded");
    expect(html).toContain("unattributable 1");
    expect(html).toContain("unsupported 1");
  });

  it("states that nothing was excluded when the store is clean", async () => {
    const root = await fixture([]);
    const { summary } = await hf_collect_metrics({ targetDir: root });
    expect(renderHtmlReport(summary)).toContain("No observations were excluded.");
  });
});

describe("telemetry aggregation", () => {
  it("answers the four questions and declares the measures it cannot derive", async () => {
    const root = await fixture(
      [
        event(1, "command.hf-init", "INITIALIZED", "2026-01-01T00:00:00.000Z", { command: "hf-init" }),
        event(2, "command.hf-plan", "PLAN_CONFIRMED", "2026-01-01T00:30:00.000Z", { command: "hf-plan" }),
        event(3, "command.hf-verify", "VERIFIED", "2026-01-01T01:00:00.000Z", { command: "hf-verify" }),
      ],
      [
        { id: "unitTestsPass", name: "Unit tests pass", status: "passed", required: true },
        { id: "typecheckPasses", name: "Typecheck passes", status: "passed", required: true },
        { id: "lintPasses", name: "Lint passes", status: "failed", required: true },
        { id: "coverageMinimum", name: "Coverage", status: "passed", required: false, threshold: 80, value: 86 },
        { id: "specDrift", name: "Spec drift", status: "failed", required: true, maximum: 0 },
      ],
    );

    const { summary } = await hf_collect_metrics({ targetDir: root });

    // Speed: derived from the recorded transition timestamps.
    const betweenPhases = summary.questions.speed.find((measure) => measure.name === "time between phases");
    expect(betweenPhases?.value).toBe(1_800_000);
    const perTask = summary.questions.speed.find((measure) => measure.name === "time per completed task");
    expect(perTask?.value).toBe(1_800_000);

    // Quality: gate pass rate, drift findings, measured coverage.
    expect(summary.questions.quality.find((measure) => measure.name === "gate pass rate")?.value).toBe(67);
    expect(summary.questions.quality.find((measure) => measure.name === "drift findings")?.value).toBe(1);
    expect(summary.questions.quality.find((measure) => measure.name === "coverage")?.value).toBe(86);

    // Token efficiency: the host does not report it.
    const tokens = summary.questions.tokens.find((measure) => measure.name === "approximate tokens per phase");
    expect(tokens?.value).toBeNull();
    expect(tokens?.reason).toContain("host");

    // Adoption: commands used, drop-off phase, override frequency.
    expect(summary.questions.adoption.find((measure) => measure.name === "commands used")?.value).toBe(3);
    expect(summary.questions.adoption.find((measure) => measure.name === "drop-off phase")?.value).toBe("VERIFIED");
    expect(summary.questions.adoption.find((measure) => measure.name === "override frequency")?.value).toBe(50);
  });

  it("writes the summary inside the project", async () => {
    const root = await fixture([event(1, "command.hf-init", "INITIALIZED", "2026-01-01T00:00:00.000Z")]);
    const result = await hf_collect_metrics({ targetDir: root });

    expect(result.path.startsWith(join(root, ".hyperflow", "telemetry"))).toBe(true);
    const written = JSON.parse(await readFile(result.path, "utf8")) as { questions: { speed: unknown[] } };
    expect(written.questions.speed.length).toBe(2);
  });
});

describe("static report", () => {
  it("renders with no external asset and no network reference", async () => {
    const root = await fixture([event(1, "command.hf-init", "INITIALIZED", "2026-01-01T00:00:00.000Z")]);
    const result = await hf_report_metrics({ targetDir: root, format: "html" });
    const html = await readFile(result.path, "utf8");

    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Speed");
    expect(html).toContain("Adoption");
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<link/i);
  });

  it("shows every figure the summary carries", async () => {
    const root = await fixture([
      event(1, "command.hf-init", "INITIALIZED", "2026-01-01T00:00:00.000Z", { command: "hf-init" }),
    ]);
    const { summary } = await hf_collect_metrics({ targetDir: root });
    const html = renderHtmlReport(summary);

    expect(html).toContain("commands used");
    expect(html).toContain("Tasks completed");
    expect(html).toContain(String(summary.counters.tasksCompleted));
  });
});
