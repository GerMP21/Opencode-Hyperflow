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
  });
});
