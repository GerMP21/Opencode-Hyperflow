import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createInitialState } from "../../src/core/schemas/index.js";
import { parseArguments } from "../../src/cli/parse.js";
import { runStatusCli } from "../../src/cli/commands/status.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-status-metrics-"));
  roots.push(root);
  await mkdir(join(root, ".hyperflow"), { recursive: true });
  const state = createInitialState("status-metrics", now);
  await writeFile(
    join(root, ".hyperflow", "state.json"),
    JSON.stringify({
      ...state,
      phase: "VERIFIED",
      project: { ...state.project, root, stackStatus: "selected" },
      approvals: { ...state.approvals, specsApproved: true, planApproved: true }
    }),
    "utf8"
  );
  await writeFile(
    join(root, ".hyperflow", "audit.log"),
    `${JSON.stringify({
      id: "EVENT-0001",
      version: 1,
      runId: null,
      event: "command.hf-verify",
      phase: "VERIFIED",
      occurredAt: now,
      actor: "system",
      details: { command: "hf-verify" }
    })}\n`,
    "utf8"
  );
  return root;
}

describe("status --metrics", () => {
  it("accepts the documented flag", () => {
    expect(parseArguments(["status", "--metrics"]).options.metrics).toBe(true);
    expect(parseArguments(["status"]).options.metrics).toBeUndefined();
  });

  it("includes the telemetry summary only when asked", async () => {
    const root = await project();

    const plain = await runStatusCli({ target: root });
    expect(plain.metrics).toBeNull();

    const withMetrics = await runStatusCli({ target: root, metrics: true });
    expect(withMetrics.metrics).not.toBeNull();
    expect(withMetrics.metrics?.counters.events).toBe(1);
    expect(withMetrics.metrics?.excluded.total).toBe(0);
  });

  it("reports no data explicitly instead of zeroed metrics", async () => {
    const root = await project();
    await writeFile(join(root, ".hyperflow", "audit.log"), "", "utf8");

    const result = await runStatusCli({ target: root, metrics: true });

    expect(result.metrics?.counters.events).toBe(0);
    const speed = result.metrics?.questions.speed.find((measure) => measure.name === "time between phases");
    expect(speed?.value).toBeNull();
    expect(speed?.reason).toContain("no phase transitions");
  });
});
