import { describe, expect, it } from "vitest";

import { inspectAgentModelsText, planAgentModelsText } from "../../src/installer/config-merge.js";

function parse(text: string): Record<string, unknown> {
  const withoutBlockComments = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const withoutLineComments = withoutBlockComments.replace(/^\s*\/\/.*$/gm, "");
  return JSON.parse(withoutLineComments) as Record<string, unknown>;
}

function agentsOf(text: string): Record<string, unknown> {
  return (parse(text).agents ?? {}) as Record<string, unknown>;
}

describe("agent model config merge", () => {
  it("reads string and expanded model forms", () => {
    const models = inspectAgentModelsText([
      "{",
      '  "agents": {',
      '    "a": { "model": "openai/gpt#high" },',
      '    "b": { "model": { "providerID": "opencode-go", "model": "qwen4-max", "variant": "low" } },',
      '    "c": { "note": "no model" }',
      "  }",
      "}",
    ].join("\n"));

    expect(models).toEqual({
      a: "openai/gpt#high",
      b: "opencode-go/qwen4-max#low",
    });
  });

  it("sets a model without touching comments or unrelated keys", () => {
    const before = [
      "{",
      "  // keep this comment",
      '  "theme": "dark",',
      '  "agents": {',
      '    "build-engineer": { "model": "old/model" },',
      '    "custom": { "model": "keep/me", "note": "keep" }',
      "  }",
      "}",
    ].join("\n");

    const { after, changed } = planAgentModelsText(before, { "build-engineer": "new/model#high" });

    expect(changed).toBe(true);
    expect(after).toContain("// keep this comment");
    expect(parse(after).theme).toBe("dark");
    expect(agentsOf(after)["build-engineer"]).toEqual({ model: "new/model#high" });
    expect(agentsOf(after).custom).toEqual({ model: "keep/me", note: "keep" });
  });

  it("adds a new agent entry", () => {
    const before = '{\n  "agents": {\n    "a": { "model": "p/m" }\n  }\n}\n';
    const { after } = planAgentModelsText(before, { b: "p/n#low" });

    expect(agentsOf(after)).toEqual({
      a: { model: "p/m" },
      b: { model: "p/n#low" },
    });
  });

  it("creates the agents object when it is missing", () => {
    const before = '{\n  "theme": "dark"\n}\n';
    const { after } = planAgentModelsText(before, { a: "p/m" });

    expect(parse(after)).toEqual({ theme: "dark", agents: { a: { model: "p/m" } } });
  });

  it("removes a model but keeps the rest of the agent object", () => {
    const before = '{\n  "agents": {\n    "a": { "model": "p/m", "note": "keep" }\n  }\n}\n';
    const { after } = planAgentModelsText(before, { a: null });

    expect(agentsOf(after)).toEqual({ a: { note: "keep" } });
  });

  it("removes an agent whose only property is the model", () => {
    const before = '{\n  "agents": {\n    "a": { "model": "p/m" },\n    "b": { "model": "p/n" }\n  }\n}\n';
    const { after } = planAgentModelsText(before, { a: null });

    expect(agentsOf(after)).toEqual({ b: { model: "p/n" } });
  });

  it("removes every agent when the preset is cleared", () => {
    const before = [
      "{",
      '  "plugins": [".opencode/plugins/hyperflow"],',
      '  "agents": {',
      '    "a": { "model": "p/a" },',
      '    "b": { "model": "p/b" },',
      '    "c": { "model": "p/c" }',
      "  }",
      "}",
    ].join("\n");

    const { after } = planAgentModelsText(before, { a: null, b: null, c: null });

    expect(() => parse(after)).not.toThrow();
    expect(agentsOf(after)).toEqual({});
    expect(parse(after).plugins).toEqual([".opencode/plugins/hyperflow"]);
  });

  it("removes non-adjacent agents and keeps the survivor valid", () => {
    const make = (): string => [
      "{",
      '  "plugins": [],',
      '  "agents": {',
      '    "a": { "model": "p/a" },',
      '    "b": { "model": "p/b" },',
      '    "c": { "model": "p/c" },',
      '    "d": { "model": "p/d" }',
      "  }",
      "}",
    ].join("\n");

    for (const remove of [
      { a: null, c: null },
      { a: null, b: null },
      { b: null, c: null },
      { a: null, b: null, c: null },
      { b: null, c: null, d: null },
    ]) {
      const { after } = planAgentModelsText(make(), remove);
      expect(() => parse(after), after).not.toThrow();
    }
  });

  it("is a no-op when nothing needs writing", () => {
    const before = '{\n  "agents": {}\n}\n';
    const { after, changed } = planAgentModelsText(before, {});

    expect(after).toBe(before);
    expect(changed).toBe(false);
  });

  it("does not create a file when there is nothing to write", () => {
    const { after, changed } = planAgentModelsText(null, {});

    expect(after).toBe("");
    expect(changed).toBe(false);
  });
});
