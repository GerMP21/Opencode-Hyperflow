import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState } from "../../src/core/schemas/index.js";
import { runApprovalsCli } from "../../src/cli/commands/approvals.js";
import { hf_request_approval } from "../../src/tools/approvals.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-approvals-cli-"));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  const base = createInitialState("approvals-cli", "2026-01-01T00:00:00.000Z");
  await repository.writeState({ ...base, phase: "IMPLEMENTING" });
  return root;
}

describe("approvals CLI", () => {
  it("approves a pending request and reports its kind and resources", async () => {
    const root = await project();
    const request = await hf_request_approval({ targetDir: root, kind: "dependency", resources: ["left-pad"] });

    const result = await runApprovalsCli({ target: root, decision: "approve", approvalId: request.approval?.id ?? "" });

    expect(result.ok).toBe(true);
    expect(result.status).toBe("approved");
    expect(result.kind).toBe("dependency");
    expect(result.resources).toEqual(["left-pad"]);
    const state = await new ArtifactRepository(root).readState();
    expect(state?.approvals.records.find((record) => record.id === request.approval?.id)?.status).toBe("approved");
    const audit = await readFile(join(root, ".hyperflow", "audit.log"), "utf8");
    expect(audit).toContain("approval.granted");
  });

  it("rejects a pending request", async () => {
    const root = await project();
    const request = await hf_request_approval({ targetDir: root, kind: "commit", resources: ["src/a.ts"] });

    const result = await runApprovalsCli({ target: root, decision: "reject", approvalId: request.approval?.id ?? "", reason: "not yet" });

    expect(result.ok).toBe(true);
    expect(result.status).toBe("rejected");
    const state = await new ArtifactRepository(root).readState();
    expect(state?.approvals.records.find((record) => record.id === request.approval?.id)?.status).toBe("rejected");
  });

  it("refuses an unknown id and writes nothing", async () => {
    const root = await project();
    const before = await new ArtifactRepository(root).readState();

    const result = await runApprovalsCli({ target: root, decision: "approve", approvalId: "APR-missing" });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("not found");
    expect(await new ArtifactRepository(root).readState()).toEqual(before);
  });

  it("refuses a second resolution", async () => {
    const root = await project();
    const request = await hf_request_approval({ targetDir: root, kind: "migration", resources: ["0001_init"] });
    const id = request.approval?.id ?? "";
    await runApprovalsCli({ target: root, decision: "approve", approvalId: id });

    const again = await runApprovalsCli({ target: root, decision: "reject", approvalId: id });

    expect(again.ok).toBe(false);
    expect(again.message).toContain("already approved");
    expect(again.status).toBe("approved");
  });
});
