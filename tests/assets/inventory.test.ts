import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { buildToolRegistry } from "../../src/plugin/tool-registry.js";
import { buildCommandRegistryWithPrompts, loadCommandPromptBodies, packagedCommandsDirectory } from "../../src/plugin/command-registry.js";
import { validateAgentPosture } from "../../src/installer/agent-posture.js";
import { loadSkillDefinitions, packagedSkillsDirectory } from "../../src/plugin/skill-registry.js";

/**
 * The shipped asset inventory.
 *
 * This test is deliberately inverted: it fails when an asset is a stub, and
 * it fails when the inventory drifts from what the product promises. The
 * previous version of this check required the assets to carry scaffold
 * markers, so a green suite meant the product was missing.
 */

const ASSETS = join(process.cwd(), "src", "assets", "opencode");

const EXPECTED = {
  agents: 16,
  commands: 21,
  skills: 37,
} as const;

const PRD_SKILLS = [
  "aat-test-writer",
  "ablation-test-planner",
  "acceptance-criteria-writer",
  "api-contract-designer",
  "architecture-planner",
  "bdd-test-writer",
  "characterization-test-writer",
  "ci-gate-designer",
  "context-budgeter",
  "data-model-designer",
  "dependency-mapper",
  "dependency-questionnaire",
  "ears-spec-writer",
  "edge-case-enumerator",
  "failure-log-compressor",
  "fixture-factory",
  "fuzz-harness-writer",
  "gherkin-writer",
  "handoff-writer",
  "minimal-diff-editor",
  "mutation-sensitivity-checker",
  "observability-planner",
  "prd-atomizer",
  "prd-normalizer",
  "property-test-generator",
  "regression-test-writer",
  "release-checklist-writer",
  "replanning-strategist",
  "requirements-interviewer",
  "secure-code-review",
  "stack-questionnaire",
  "task-dag-builder",
  "tdd-red-green-refactor",
  "test-library-selector",
] as const;

/** The three skills the project keeps beyond the PRD inventory. */
const PROJECT_EXTENSIONS = ["prd-atomization", "tdd-workflow", "workflow-gates"] as const;

async function listFiles(directory: string, extension: string): Promise<string[]> {
  const entries = await readdir(directory);
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(directory, entry);
    if ((await stat(path)).isFile() && entry.endsWith(extension)) files.push(path);
  }
  return files.sort();
}

async function listSkillDirectories(directory: string): Promise<string[]> {
  const entries = await readdir(directory);
  const directories: string[] = [];
  for (const entry of entries) {
    if ((await stat(join(directory, entry))).isDirectory()) directories.push(entry);
  }
  return directories.sort();
}

/** Markers that mean an asset is a scaffold, not a shipped asset. */
const SCAFFOLD_MARKERS = [/status:\s*scaffolded/, /Not implemented/, /TODO: Implement/] as const;

/** The files among `files` that carry a scaffold marker, with the marker found. */
async function scaffoldsIn(files: readonly string[]): Promise<string[]> {
  const found: string[] = [];
  for (const file of files) {
    const content = await readFile(file, "utf8");
    const marker = SCAFFOLD_MARKERS.find((pattern) => pattern.test(content));
    if (marker !== undefined) found.push(`${file}: ${marker.source}`);
  }
  return found;
}

function frontmatter(content: string): string {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  return match?.[1] ?? "";
}

describe("shipped asset inventory", () => {
  it("ships the agents the product promises", async () => {
    const agents = await listFiles(join(ASSETS, "agents"), ".md");
    expect(agents).toHaveLength(EXPECTED.agents);
  });

  it("ships the command prompt bodies the product promises", async () => {
    const commands = await listFiles(join(ASSETS, "commands"), ".md");
    expect(commands).toHaveLength(EXPECTED.commands);
  });

  it("ships the skills the product promises, plus the declared extensions", async () => {
    const skills = await listSkillDirectories(join(ASSETS, "skills"));
    expect(skills).toHaveLength(EXPECTED.skills);

    for (const skill of PRD_SKILLS) {
      expect(skills, `PRD skill ${skill} is shipped`).toContain(skill);
    }
    for (const extension of PROJECT_EXTENSIONS) {
      expect(skills, `project extension ${extension} is shipped`).toContain(extension);
    }
  });

  it("gives every agent valid frontmatter", async () => {
    const agents = await listFiles(join(ASSETS, "agents"), ".md");
    for (const agent of agents) {
      const content = await readFile(agent, "utf8");
      const fields = frontmatter(content);
      expect(fields, `${agent} has frontmatter`).not.toBe("");
      expect(fields, `${agent} names itself`).toMatch(/^name:\s*\S+/m);
      expect(fields, `${agent} describes itself`).toMatch(/^description:\s*\S+/m);
      // The OpenCode 2 host accepts only these three mode values and skips an
      // agent file whose frontmatter declares anything else.
      expect(fields, `${agent} declares a mode`).toMatch(/^mode:\s*(primary|subagent|all)\s*$/m);
    }
  });

  it("gives every command a description and an agent that exists", async () => {
    const commands = await listFiles(join(ASSETS, "commands"), ".md");
    const agents = new Set(
      (await listFiles(join(ASSETS, "agents"), ".md")).map((path) => path.split("/").pop()?.replace(/\.md$/, "")),
    );

    for (const command of commands) {
      const content = await readFile(command, "utf8");
      const fields = frontmatter(content);
      expect(fields, `${command} has frontmatter`).not.toBe("");
      expect(fields, `${command} has a description`).toMatch(/^description:\s*\S+/m);

      const agent = /^agent:\s*(\S+)/m.exec(fields)?.[1];
      expect(agent, `${command} names an agent`).toBeDefined();
      expect(agents, `${command} resolves to an installed agent`).toContain(agent);
    }
  });

  it("gives every skill valid frontmatter and content", async () => {
    const skills = await listSkillDirectories(join(ASSETS, "skills"));
    for (const skill of skills) {
      const path = join(ASSETS, "skills", skill, "SKILL.md");
      const content = await readFile(path, "utf8");
      const fields = frontmatter(content);
      expect(fields, `${skill} has frontmatter`).not.toBe("");
      expect(fields, `${skill} names itself`).toMatch(new RegExp(`^name:\\s*${skill}\\s*$`, "m"));
      expect(fields, `${skill} describes itself`).toMatch(/^description:\s*\S+/m);
      expect(content.length, `${skill} has content`).toBeGreaterThan(400);
    }
  });

  it("ships no stubs and no unimplemented markers", async () => {
    const files = [
      ...(await listFiles(join(ASSETS, "agents"), ".md")),
      ...(await listFiles(join(ASSETS, "commands"), ".md")),
      ...(await listSkillDirectories(join(ASSETS, "skills"))).map((skill) => join(ASSETS, "skills", skill, "SKILL.md")),
    ];

    expect(await scaffoldsIn(files)).toEqual([]);
  });

  it("detects a planted scaffold marker", async () => {
    // The check above is only meaningful if it can fail.
    const directory = await mkdtemp(join(tmpdir(), "hyperflow-inventory-"));
    try {
      const planted = ["---\nstatus: scaffolded\n---\n", "Not implemented yet.\n", "// TODO: Implement this skill\n"];
      const files = await Promise.all(
        planted.map(async (content, index) => {
          const path = join(directory, `asset-${String(index)}.md`);
          await writeFile(path, content, "utf8");
          return path;
        }),
      );
      const clean = join(directory, "clean.md");
      await writeFile(clean, "---\nstatus: released\n---\nReal content.\n", "utf8");

      const found = await scaffoldsIn([...files, clean]);
      expect(found).toHaveLength(planted.length);
      expect(found.some((entry) => entry.startsWith(clean))).toBe(false);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("carries version and status metadata on every shipped asset", async () => {
    const files = [
      ...(await listFiles(join(ASSETS, "agents"), ".md")),
      ...(await listFiles(join(ASSETS, "commands"), ".md")),
      ...(await listSkillDirectories(join(ASSETS, "skills"))).map((skill) => join(ASSETS, "skills", skill, "SKILL.md")),
    ];

    for (const file of files) {
      const fields = frontmatter(await readFile(file, "utf8"));
      expect(fields, `${file} carries a version`).toMatch(/^version:\s*\S+/m);
      expect(fields, `${file} carries a status`).toMatch(/^status:\s*(released|v1\.0-target)$/m);
    }
  });

  it("has no per-file tool wrappers left behind", async () => {
    await expect(stat(join(ASSETS, "tools"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(ASSETS, "plugins"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("exposes the tool surface through the registry", () => {
    const registry = buildToolRegistry();
    expect(registry.length).toBe(43);
    for (const tool of registry) {
      expect(tool.name, "tool names are namespaced by prefix").toMatch(/^hf_/);
    }
  });
});

describe("packaged content resolves from the package", () => {
  it("resolves the command and skill directories relative to the module", () => {
    expect(packagedCommandsDirectory().endsWith("assets/opencode/commands/")).toBe(true);
    expect(packagedSkillsDirectory().endsWith("assets/opencode/skills/")).toBe(true);
  });

  it("loads all 21 command prompt bodies with valid frontmatter", async () => {
    const commands = await loadCommandPromptBodies();

    expect(commands).toHaveLength(21);
    for (const command of commands) {
      expect(command.name).toMatch(/^hf-[a-z0-9-]+$/);
      expect(command.name, `${command.path} has frontmatter`).toBe(command.path.split("/").pop()?.replace(/\.md$/, ""));
      expect(command.description, `${command.name} has a description`).toBeTruthy();
      expect(command.agent, `${command.name} names an agent`).toBeTruthy();
      expect(command.body.trim().length, `${command.name} has a prompt body`).toBeGreaterThan(40);
      expect(command.content.startsWith("---\n"), `${command.name} carries frontmatter`).toBe(true);
    }
  });

  it("loads all 37 skills with valid frontmatter", async () => {
    const skills = await loadSkillDefinitions();

    expect(skills).toHaveLength(37);
    for (const skill of skills) {
      expect(skill.name.length).toBeGreaterThan(0);
      expect(skill.description.length).toBeGreaterThan(0);
      expect(skill.content.startsWith("---\n"), `${skill.name} carries frontmatter`).toBe(true);
      expect(skill.content).toContain(`name: ${skill.name}`);
    }
  });

  it("keeps every agent within the documented posture", async () => {
    const directory = join(ASSETS, "agents");
    const files = (await readdir(directory)).filter((entry) => entry.endsWith(".md"));
    const assets = await Promise.all(
      files.map(async (entry) => ({ path: entry, content: await readFile(join(directory, entry), "utf8") }))
    );

    expect(files).toHaveLength(16);
    expect(validateAgentPosture(assets)).toEqual([]);
  });

  it("binds every command to the agent the docs and the registry name", async () => {
    const entries = await buildCommandRegistryWithPrompts();

    const agentsDoc = await readFile(join(process.cwd(), "docs", "agents.md"), "utf8");
    const detailed = new Map<string, string>();
    for (const match of agentsDoc.matchAll(/^\| `(\/hf-[a-z-]+)` \| `([a-z-]+)` \|/gm)) {
      if (match[1] !== undefined && match[2] !== undefined) detailed.set(match[1].slice(1), match[2]);
    }
    expect(detailed.size, "docs/agents.md binds all 21 commands").toBe(21);

    const commandsDoc = await readFile(join(process.cwd(), "docs", "commands.md"), "utf8");
    const quick = new Map<string, string>();
    for (const match of commandsDoc.matchAll(/^\| `(\/hf-[a-z-]+)` \| `?([a-z-]+)`? \|/gm)) {
      if (match[1] !== undefined && match[2] !== undefined) quick.set(match[1].slice(1), match[2]);
    }
    expect(quick.size, "docs/commands.md binds all 21 commands").toBe(21);

    for (const entry of entries) {
      expect(entry.agent, `${entry.name} has an agent`).toBeTruthy();
      expect(entry.agent, `${entry.name} matches docs/agents.md`).toBe(detailed.get(entry.name));
      expect(entry.agent, `${entry.name} matches docs/commands.md`).toBe(quick.get(entry.name));
    }
  });
});
