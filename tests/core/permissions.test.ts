import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import {
  evaluatePermission,
  permissionOperations,
  permissionPhases,
  type PermissionPhase
} from "../../src/core/permissions.js";
import { createInitialState } from "../../src/core/schemas/index.js";
import { hf_has_approval, hf_request_approval, hf_resolve_approval } from "../../src/tools/approvals.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-permissions-"));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  const base = createInitialState("permissions", "2026-01-01T00:00:00.000Z");
  await repository.writeState({ ...base, phase: "IMPLEMENTING" });
  return root;
}

interface RowCase {
  readonly phase: PermissionPhase;
  readonly permitted: () => boolean;
  readonly refused: () => boolean;
  readonly refusalNames: readonly string[];
}

const rows: readonly RowCase[] = [
  {
    phase: "PRD_INGESTION",
    permitted: () => evaluatePermission({ phase: "PRD_INGESTION", operation: "edit-hyperflow", target: ".hyperflow/prd/source.md" }).allowed,
    refused: () => evaluatePermission({ phase: "PRD_INGESTION", operation: "edit-app-code", target: "src/index.ts" }).allowed,
    refusalNames: ["PRD_INGESTION", "src/index.ts", "PRD ingestion phase"]
  },
  {
    phase: "SPEC",
    permitted: () => evaluatePermission({ phase: "SPEC", operation: "edit-hyperflow", target: ".hyperflow/specs/SPEC-0001.md" }).allowed,
    refused: () => evaluatePermission({ phase: "SPEC", operation: "edit-app-code", target: "src/index.ts" }).allowed,
    refusalNames: ["SPEC", "src/index.ts", "spec phase"]
  },
  {
    phase: "PLANNING",
    permitted: () => evaluatePermission({ phase: "PLANNING", operation: "read", target: "src/index.ts" }).allowed,
    refused: () => evaluatePermission({ phase: "PLANNING", operation: "edit-app-code", target: "src/index.ts" }).allowed,
    refusalNames: ["PLANNING", "src/index.ts", "planning phase"]
  },
  {
    phase: "REPLANNING",
    permitted: () => evaluatePermission({ phase: "REPLANNING", operation: "edit-hyperflow", target: ".hyperflow/plans/PLAN-0002.md" }).allowed,
    refused: () => evaluatePermission({ phase: "REPLANNING", operation: "edit-hyperflow", target: ".hyperflow/specs/SPEC-0001.md" }).allowed,
    refusalNames: ["REPLANNING", ".hyperflow/specs/SPEC-0001.md", "re-plan phase"]
  },
  {
    phase: "IMPLEMENTATION",
    permitted: () => evaluatePermission({ phase: "IMPLEMENTATION", operation: "edit-app-code", target: "src/index.ts" }).allowed,
    refused: () => evaluatePermission({ phase: "IMPLEMENTATION", operation: "deploy", target: "kubectl apply -f k8s/" }).allowed,
    refusalNames: ["deploy", "kubectl apply -f k8s/", "denied in every phase"]
  },
  {
    phase: "BUGFIX",
    permitted: () => evaluatePermission({ phase: "BUGFIX", operation: "edit-app-code", target: "src/index.ts", context: { regressionTestObserved: true } }).allowed,
    refused: () => evaluatePermission({ phase: "BUGFIX", operation: "edit-app-code", target: "src/index.ts" }).allowed,
    refusalNames: ["BUGFIX", "src/index.ts", "regression test"]
  },
  {
    phase: "REFACTOR",
    permitted: () => evaluatePermission({ phase: "REFACTOR", operation: "edit-app-code", target: "src/index.ts", context: { characterizationSufficient: true } }).allowed,
    refused: () => evaluatePermission({ phase: "REFACTOR", operation: "edit-app-code", target: "src/index.ts" }).allowed,
    refusalNames: ["REFACTOR", "src/index.ts", "characterization tests"]
  },
  {
    phase: "VERIFICATION",
    permitted: () => evaluatePermission({ phase: "VERIFICATION", operation: "read", target: "src/index.ts" }).allowed,
    refused: () => evaluatePermission({ phase: "VERIFICATION", operation: "edit-app-code", target: "src/index.ts" }).allowed,
    refusalNames: ["VERIFICATION", "src/index.ts", "read-only"]
  },
  {
    phase: "RELEASE",
    permitted: () => evaluatePermission({ phase: "RELEASE", operation: "edit-hyperflow", target: ".hyperflow/release.md" }).allowed,
    refused: () => evaluatePermission({ phase: "RELEASE", operation: "edit-app-code", target: "src/index.ts" }).allowed,
    refusalNames: ["RELEASE", "src/index.ts", "release phase"]
  }
];

describe("phase-scoped permission table", () => {
  it("has exactly nine rows and nine operation categories", () => {
    expect(permissionPhases).toHaveLength(9);
    expect(permissionOperations).toHaveLength(9);
  });

  for (const row of rows) {
    it(`permits and refuses operations in ${row.phase}`, () => {
      expect(row.permitted(), `${row.phase} permitted operation`).toBe(true);
      expect(row.refused(), `${row.phase} refused operation`).toBe(false);
    });

    it(`names the phase, target and blocking rule when ${row.phase} refuses`, () => {
      const refused = row.phase === "IMPLEMENTATION"
        ? evaluatePermission({ phase: "IMPLEMENTATION", operation: "deploy", target: "kubectl apply -f k8s/" })
        : row.phase === "VERIFICATION"
          ? evaluatePermission({ phase: "VERIFICATION", operation: "edit-app-code", target: "src/index.ts" })
          : row.phase === "RELEASE"
            ? evaluatePermission({ phase: "RELEASE", operation: "edit-app-code", target: "src/index.ts" })
            : row.phase === "BUGFIX"
              ? evaluatePermission({ phase: "BUGFIX", operation: "edit-app-code", target: "src/index.ts" })
              : row.phase === "REFACTOR"
                ? evaluatePermission({ phase: "REFACTOR", operation: "edit-app-code", target: "src/index.ts" })
                : evaluatePermission({ phase: row.phase, operation: "edit-app-code", target: row.phase === "REPLANNING" ? ".hyperflow/specs/SPEC-0001.md" : "src/index.ts" });

      const rendered = `${refused.reason} ${refused.rule}`;
      for (const name of row.refusalNames) {
        expect(rendered.toLowerCase()).toContain(name.toLowerCase());
      }
    });
  }

  it("denies deploy in every phase", () => {
    for (const phase of permissionPhases) {
      const verdict = evaluatePermission({ phase, operation: "deploy", target: "kubectl apply -f k8s/" });
      expect(verdict.allowed, `${phase} deploy`).toBe(false);
      expect(verdict.reason, `${phase} deploy reason`).toContain("denied in every phase");
      expect(verdict.approvalKind, `${phase} deploy grant`).toBeNull();
    }
  });

  it("marks grants required for installs, migrations, deletions and commits", () => {
    const expectations = [
      ["dependency-install", "dependency"],
      ["migration", "migration"],
      ["delete-files", "delete-files"],
      ["commit", "commit"]
    ] as const;

    for (const [operation, kind] of expectations) {
      const verdict = evaluatePermission({ phase: "IMPLEMENTATION", operation, target: "src/index.ts" });
      expect(verdict.allowed, `${operation} without grant`).toBe(false);
      expect(verdict.approvalKind).toBe(kind);
    }
  });

  it("requires the behavior-change grant for a refactor that changes observable behaviour", () => {
    const verdict = evaluatePermission({
      phase: "REFACTOR",
      operation: "edit-app-code",
      target: "src/parser.ts",
      context: { characterizationSufficient: true, changesBehavior: true }
    });

    expect(verdict.allowed).toBe(false);
    expect(verdict.approvalKind).toBe("refactor-behavior-change");
  });

  it("names the missing regression test when a bugfix edit has no observed failure", () => {
    const verdict = evaluatePermission({ phase: "BUGFIX", operation: "edit-app-code", target: "src/invoice.ts" });

    expect(verdict.allowed).toBe(false);
    expect(verdict.reason).toContain("requires a regression test reproducing the defect to exist and be observed failing");
    expect(verdict.reason).toContain("BUGFIX");
    expect(verdict.reason).toContain("src/invoice.ts");
  });

  it("names the missing characterization tests when a refactor edit is premature", () => {
    const verdict = evaluatePermission({ phase: "REFACTOR", operation: "edit-app-code", target: "src/billing.ts" });

    expect(verdict.allowed).toBe(false);
    expect(verdict.reason).toContain("requires characterization tests to exist or be confirmed sufficient");
    expect(verdict.reason).toContain("REFACTOR");
    expect(verdict.reason).toContain("src/billing.ts");
  });

  it("requires the security-critical grant for a security-critical path, whatever the phase", () => {
    const verdict = evaluatePermission({
      phase: "REFACTOR",
      operation: "edit-app-code",
      target: "src/auth/session.ts",
      context: { characterizationSufficient: true, changesBehavior: true }
    });

    expect(verdict.allowed).toBe(false);
    expect(verdict.approvalKind).toBe("security-critical-code");
  });

  it("does not authorise a second path with a grant scoped to the first", async () => {
    const root = await project();
    const requested = await hf_request_approval({ targetDir: root, kind: "delete-files", resources: ["src/old.ts"], reason: "remove dead module" });
    expect(requested.ok).toBe(true);
    const resolved = await hf_resolve_approval({ targetDir: root, approvalId: requested.approval?.id ?? "", decision: "approved" });
    expect(resolved.ok).toBe(true);

    const covered = await hf_has_approval({ targetDir: root, kind: "delete-files", resource: "src/old.ts" });
    const other = await hf_has_approval({ targetDir: root, kind: "delete-files", resource: "src/keep.ts" });

    expect(covered.allowed).toBe(true);
    expect(other.allowed).toBe(false);
  });
});
