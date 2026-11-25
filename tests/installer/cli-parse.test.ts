import { describe, expect, it } from "vitest";

import { parseArguments } from "../../src/cli/parse.js";

describe("CLI argument parsing", () => {
  it("parses the preset option in both forms", () => {
    expect(parseArguments(["install", "--preset", "free"]).options.preset).toBe("free");
    expect(parseArguments(["install", "--preset=free"]).options.preset).toBe("free");
  });

  it("requires a value for the preset option", () => {
    expect(() => parseArguments(["install", "--preset"])).toThrow(/requires a value/);
  });

  it("rejects an unknown option", () => {
    expect(() => parseArguments(["install", "--nope"])).toThrow(/Unknown option/);
  });

  it("keeps existing options working", () => {
    const parsed = parseArguments(["install", "--dry-run", "--target", "/tmp/x"]);
    expect(parsed.command).toBe("install");
    expect(parsed.options["dry-run"]).toBe(true);
    expect(parsed.options.target).toBe("/tmp/x");
    expect(parsed.arguments).toEqual(["install"]);
  });

  it("accepts the explicit unresolved-package opt-in", () => {
    expect(parseArguments(["install", "--allow-unresolved"]).options["allow-unresolved"]).toBe(true);
  });

  it("keeps positional arguments for subcommands", () => {
    const parsed = parseArguments(["approvals", "approve", "APR-abc123", "--reason", "reviewed"]);
    expect(parsed.command).toBe("approvals");
    expect(parsed.arguments).toEqual(["approvals", "approve", "APR-abc123"]);
    expect(parsed.options.reason).toBe("reviewed");
  });
});
