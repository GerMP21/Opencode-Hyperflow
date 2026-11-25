import { describe, expect, it } from "vitest";

import { classifyAudit, describeFinding, isBlockingSeverity } from "../../scripts/audit-lib.mjs";

const advisory = (id: string, severity = "high") => ({
  title: `Advisory ${id}`,
  url: `https://github.com/advisories/${id}`,
  severity
});

describe("production audit classification", () => {
  it("blocks a high advisory on a direct production dependency", () => {
    const result = classifyAudit({
      vulnerabilities: {
        zod: { name: "zod", severity: "high", isDirect: true, via: [advisory("GHSA-direct")], effects: [], fixAvailable: { version: "4.6.6" } }
      }
    });

    expect(result.ok).toBe(false);
    expect(result.direct).toEqual([
      {
        package: "zod",
        severity: "high",
        advisories: ["https://github.com/advisories/GHSA-direct"],
        owners: [],
        fixedIn: "4.6.6"
      }
    ]);
  });

  it("reports a transitive advisory without failing the gate", () => {
    const result = classifyAudit({
      vulnerabilities: {
        "brace-expansion": {
          name: "brace-expansion",
          severity: "high",
          isDirect: false,
          via: [advisory("GHSA-upstream")],
          effects: ["@opencode/plugin"],
          fixAvailable: false
        }
      }
    });

    expect(result.ok).toBe(true);
    expect(result.transitive).toHaveLength(1);
    expect(describeFinding(result.transitive[0])).toContain("via @opencode/plugin");
  });

  it("ignores moderate and low advisories", () => {
    const result = classifyAudit({
      vulnerabilities: {
        minimatch: { name: "minimatch", severity: "moderate", isDirect: true, via: [advisory("GHSA-mod", "moderate")] }
      }
    });

    expect(result.ok).toBe(true);
    expect(result.direct).toEqual([]);
    expect(result.transitive).toEqual([]);
    expect(isBlockingSeverity("moderate")).toBe(false);
    expect(isBlockingSeverity("critical")).toBe(true);
  });

  it("honours an allowlist and fails when an entry goes stale", () => {
    const report = {
      vulnerabilities: {
        "brace-expansion": {
          name: "brace-expansion",
          severity: "high",
          isDirect: true,
          via: [advisory("GHSA-upstream")],
          effects: []
        }
      }
    };

    const allowed = classifyAudit(report, [{ package: "brace-expansion", advisory: "GHSA-upstream" }]);
    expect(allowed.ok).toBe(true);
    expect(allowed.allowed).toHaveLength(1);
    expect(allowed.staleAllowlist).toEqual([]);

    const stale = classifyAudit({ vulnerabilities: {} }, [{ package: "brace-expansion", advisory: "GHSA-upstream" }]);
    expect(stale.ok).toBe(false);
    expect(stale.staleAllowlist).toEqual([{ package: "brace-expansion", advisory: "GHSA-upstream" }]);
  });
});
