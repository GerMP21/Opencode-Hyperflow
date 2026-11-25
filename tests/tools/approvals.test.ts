import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { ApprovalKindSchema, createInitialState } from "../../src/core/schemas/index.js";
import { hf_has_approval, hf_request_approval, hf_resolve_approval } from "../../src/tools/approvals.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-approvals-"));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  const base = createInitialState("approvals", "2026-01-01T00:00:00.000Z");
  await repository.writeState({ ...base, phase: "IMPLEMENTING" });
  return root;
}

const kinds = ApprovalKindSchema.options;

describe("approval kinds", () => {
  it("supports exactly ten requestable kinds", () => {
    expect(kinds).toHaveLength(10);
    expect(kinds).toContain("replan");
    expect(kinds).not.toContain("release");
  });

  for (const kind of kinds) {
    it(`requests and grants ${kind}`, async () => {
      const root = await project();

      const request = await hf_request_approval({ targetDir: root, kind, resources: ["src/a.ts"], reason: "needed" });
      expect(request.ok).toBe(true);
      expect(request.approval?.kind).toBe(kind);
      expect(request.approval?.status).toBe("pending");
      expect(request.approval?.resolvedAt).toBeNull();

      const resolved = await hf_resolve_approval({ targetDir: root, approvalId: request.approval?.id ?? "", decision: "approved" });
      expect(resolved.ok).toBe(true);
      expect(resolved.approval?.status).toBe("approved");
      expect(resolved.approval?.resolvedAt).not.toBeNull();

      // Durable: a fresh repository, as a later process would build, sees the grant.
      const reopened = await new ArtifactRepository(root).readState();
      expect(reopened?.approvals.records.find((record) => record.id === request.approval?.id)).toMatchObject({ kind, status: "approved" });
      // The covered resources live beside state.json, keyed by approval id.
      const scopes = JSON.parse(await readFile(join(root, ".hyperflow", "approval-scopes.json"), "utf8")) as {
        scopes: Array<{ id: string; kind: string; resources: string[] }>;
      };
      expect(scopes.scopes.find((scope) => scope.id === request.approval?.id)).toEqual({ id: request.approval?.id, kind, resources: ["src/a.ts"] });
      await expect(hf_has_approval({ targetDir: root, kind, resource: "src/a.ts" })).resolves.toMatchObject({ allowed: true });
    });
  }

  it("refuses a kind outside the ten and records nothing", async () => {
    const root = await project();
    const statePath = join(root, ".hyperflow", "state.json");
    const before = await readFile(statePath);

    const result = await hf_request_approval({ targetDir: root, kind: "publish", resources: ["src/a.ts"] });
    const after = await readFile(statePath);

    expect(result.ok).toBe(false);
    expect(result.message).toContain("Accepted kinds:");
    expect(result.message).toContain("specs");
    expect(result.approval).toBeNull();
    expect(before.equals(after)).toBe(true);
  });

  it("records a rejection rather than a grant", async () => {
    const root = await project();
    const request = await hf_request_approval({ targetDir: root, kind: "commit", resources: ["src/a.ts"] });
    const resolved = await hf_resolve_approval({ targetDir: root, approvalId: request.approval?.id ?? "", decision: "rejected", reason: "not yet" });

    expect(resolved.ok).toBe(true);
    expect(resolved.approval?.status).toBe("rejected");
    const state = await new ArtifactRepository(root).readState();
    expect(state?.approvals.records.find((record) => record.id === resolved.approval?.id)?.status).toBe("rejected");
  });

  it("refuses an already-resolved approval", async () => {
    const root = await project();
    const request = await hf_request_approval({ targetDir: root, kind: "dependency", resources: ["left-pad"] });
    const id = request.approval?.id ?? "";
    await hf_resolve_approval({ targetDir: root, approvalId: id, decision: "approved" });

    const again = await hf_resolve_approval({ targetDir: root, approvalId: id, decision: "rejected" });

    expect(again.ok).toBe(false);
    expect(again.message).toContain("already approved");
    const state = await new ArtifactRepository(root).readState();
    expect(state?.approvals.records.find((record) => record.id === id)?.status).toBe("approved");
  });

  it("refuses an unknown decision and leaves the request pending", async () => {
    const root = await project();
    const request = await hf_request_approval({ targetDir: root, kind: "migration", resources: ["0001_init"] });

    const result = await hf_resolve_approval({ targetDir: root, approvalId: request.approval?.id ?? "", decision: "maybe" });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("Unknown decision");
    const state = await new ArtifactRepository(root).readState();
    expect(state?.approvals.records.find((record) => record.id === request.approval?.id)?.status).toBe("pending");
  });
});

describe("durable grants", () => {
  it("survives a restart because the grant lives in state.json", async () => {
    const root = await project();
    const request = await hf_request_approval({ targetDir: root, kind: "migration", resources: ["migrations/0001_add_users.sql"] });
    await hf_resolve_approval({ targetDir: root, approvalId: request.approval?.id ?? "", decision: "approved" });

    // A fresh repository, as a later session would construct.
    const reopened = new ArtifactRepository(root);
    const state = await reopened.readState();
    const record = state?.approvals.records.find((candidate) => candidate.id === request.approval?.id);

    expect(record?.kind).toBe("migration");
    expect(record?.status).toBe("approved");
    expect(record?.resolvedAt).not.toBeNull();

    const lookup = await hf_has_approval({ targetDir: root, kind: "migration", resource: "migrations/0001_add_users.sql" });
    expect(lookup.allowed).toBe(true);
    expect(lookup.approvalId).toBe(record?.id);
  });

  it("does not cover a path the grant did not name", async () => {
    const root = await project();
    const request = await hf_request_approval({ targetDir: root, kind: "delete-files", resources: ["src/old.ts"] });
    await hf_resolve_approval({ targetDir: root, approvalId: request.approval?.id ?? "", decision: "grant" });

    await expect(hf_has_approval({ targetDir: root, kind: "delete-files", resource: "src/old.ts" })).resolves.toMatchObject({ allowed: true });
    await expect(hf_has_approval({ targetDir: root, kind: "delete-files", resource: "src/keep.ts" })).resolves.toMatchObject({ allowed: false });
  });

  it("does not authorise a pending request", async () => {
    const root = await project();
    await hf_request_approval({ targetDir: root, kind: "commit", resources: ["src/a.ts"] });

    const lookup = await hf_has_approval({ targetDir: root, kind: "commit", resource: "src/a.ts" });
    expect(lookup.allowed).toBe(false);
  });

  it("covers a globbed scope", async () => {
    const root = await project();
    const request = await hf_request_approval({ targetDir: root, kind: "delete-files", resources: ["src/generated/**"] });
    await hf_resolve_approval({ targetDir: root, approvalId: request.approval?.id ?? "", decision: "approved" });

    await expect(hf_has_approval({ targetDir: root, kind: "delete-files", resource: "src/generated/a/b.ts" })).resolves.toMatchObject({ allowed: true });
    await expect(hf_has_approval({ targetDir: root, kind: "delete-files", resource: "src/index.ts" })).resolves.toMatchObject({ allowed: false });
  });

  it("rejects an unknown lookup kind without throwing", async () => {
    const root = await project();
    const lookup = await hf_has_approval({ targetDir: root, kind: "release", resource: "src/a.ts" });

    expect(lookup.ok).toBe(false);
    expect(lookup.allowed).toBe(false);
    expect(lookup.message).toContain("Accepted kinds:");
  });
});
