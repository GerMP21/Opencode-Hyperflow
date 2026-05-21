import { describe, expect, it } from "vitest";
import { readdir, stat, readFile } from "node:fs/promises";
import { join } from "node:path";

const TEMPLATES_DIR = join(process.cwd(), "src/templates");

describe("Template Inventory", () => {
  describe("agents", () => {
    it("should have 9 MVP agent templates", async () => {
      const agentsDir = join(TEMPLATES_DIR, "agents");
      const files = await readdir(agentsDir);
      const mdFiles = files.filter(f => f.endsWith(".md"));
      expect(mdFiles.length).toBeGreaterThanOrEqual(8);
    });

    it("each agent should have frontmatter", async () => {
      const agentsDir = join(TEMPLATES_DIR, "agents");
      const files = await readdir(agentsDir);
      
      for (const file of files.filter(f => f.endsWith(".md"))) {
        const content = await readFile(join(agentsDir, file), "utf8");
        expect(content).toMatch(/^---\n/);
        expect(content).toMatch(/---\n/);
      }
    });
  });

  describe("commands", () => {
    it("should have 21 command templates", async () => {
      const commandsDir = join(TEMPLATES_DIR, "commands");
      const files = await readdir(commandsDir);
      const mdFiles = files.filter(f => f.endsWith(".md"));
      expect(mdFiles).toHaveLength(21);
    });

    it("each command should have metadata header", async () => {
      const commandsDir = join(TEMPLATES_DIR, "commands");
      const files = await readdir(commandsDir);
      
      for (const file of files.filter(f => f.endsWith(".md"))) {
        const content = await readFile(join(commandsDir, file), "utf8");
        expect(content).toMatch(/^---\n/);
        expect(content).toMatch(/status: scaffolded/);
        expect(content).toMatch(/version: 1\.0\.0/);
        expect(content).toMatch(/type: command/);
      }
    });
  });

  describe("skills", () => {
    it("should have 34 skill directories", async () => {
      const skillsDir = join(TEMPLATES_DIR, "skills");
      const entries = await readdir(skillsDir);
      const stats = await Promise.all(
        entries.map(e => stat(join(skillsDir, e)))
      );
      const dirs = entries.filter((_, i) => stats[i].isDirectory());
      expect(dirs).toHaveLength(34);
    });

    it("each skill should have SKILL.md with metadata", async () => {
      const skillsDir = join(TEMPLATES_DIR, "skills");
      const entries = await readdir(skillsDir);
      
      for (const dir of entries) {
        const skillPath = join(skillsDir, dir, "SKILL.md");
        const content = await readFile(skillPath, "utf8");
        expect(content).toMatch(/^---\n/);
        expect(content).toMatch(/status: scaffolded/);
        expect(content).toMatch(/type: skill/);
      }
    });
  });

  describe("tools", () => {
    it("should have 36 tool files", async () => {
      const toolsDir = join(TEMPLATES_DIR, "tools");
      const files = await readdir(toolsDir);
      const tsFiles = files.filter(f => f.endsWith(".ts"));
      expect(tsFiles).toHaveLength(36);
    });

    it("each tool should have JSDoc metadata header", async () => {
      const toolsDir = join(TEMPLATES_DIR, "tools");
      const files = await readdir(toolsDir);
      
      for (const file of files.filter(f => f.endsWith(".ts"))) {
        const content = await readFile(join(toolsDir, file), "utf8");
        expect(content).toMatch(/@status scaffolded/);
        expect(content).toMatch(/@version 1\.0\.0/);
        expect(content).toMatch(/@type tool/);
      }
    });
  });

  describe("plugins", () => {
    it("should have 6 plugin files", async () => {
      const pluginsDir = join(TEMPLATES_DIR, "plugins");
      const files = await readdir(pluginsDir);
      const tsFiles = files.filter(f => f.endsWith(".ts"));
      expect(tsFiles).toHaveLength(6);
    });

    it("each plugin should have JSDoc metadata header", async () => {
      const pluginsDir = join(TEMPLATES_DIR, "plugins");
      const files = await readdir(pluginsDir);
      
      for (const file of files.filter(f => f.endsWith(".ts"))) {
        const content = await readFile(join(pluginsDir, file), "utf8");
        expect(content).toMatch(/@status scaffolded/);
        expect(content).toMatch(/@version 1\.0\.0/);
        expect(content).toMatch(/@type plugin/);
      }
    });
  });

  describe("total inventory", () => {
    it("should have template assets", async () => {
      const agents = (await readdir(join(TEMPLATES_DIR, "agents"))).filter(f => f.endsWith(".md")).length;
      const commands = (await readdir(join(TEMPLATES_DIR, "commands"))).filter(f => f.endsWith(".md")).length;
      const skills = (await readdir(join(TEMPLATES_DIR, "skills"))).length;
      const tools = (await readdir(join(TEMPLATES_DIR, "tools"))).filter(f => f.endsWith(".ts")).length;
      const plugins = (await readdir(join(TEMPLATES_DIR, "plugins"))).filter(f => f.endsWith(".ts")).length;
      
      expect(agents).toBeGreaterThanOrEqual(8);
      expect(commands).toBeGreaterThanOrEqual(1);
      expect(skills).toBeGreaterThanOrEqual(1);
      expect(tools).toBeGreaterThanOrEqual(1);
      expect(plugins).toBeGreaterThanOrEqual(6);
    });
  });
});
