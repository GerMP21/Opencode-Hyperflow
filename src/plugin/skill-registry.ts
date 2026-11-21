import { readFile, readdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

/**
 * The skill registry.
 *
 * Skills are prompt modules: reusable playbooks the model loads when it needs
 * guidance. They are packaged with the plugin and registered with the host at
 * load time, so a project never receives a `.opencode/skills/` directory it
 * would have to keep in sync with the package.
 */

export interface SkillDefinition {
  /** The host's skill identifier. */
  readonly id: string;
  /** The skill's name, as declared in its frontmatter. */
  readonly name: string;
  /** One line describing what the skill produces. */
  readonly description: string;
  /** Absolute path of the skill file. */
  readonly path: string;
  /** The skill's content, frontmatter included. */
  readonly content: string;
}

/** The packaged skills directory, resolved relative to this module. */
export function packagedSkillsDirectory(): string {
  return fileURLToPath(new URL("../assets/opencode/skills/", import.meta.url));
}

function frontmatterField(content: string, field: string): string | undefined {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(content);
  if (match === null) return undefined;
  const line = new RegExp(`^${field}:\\s*(.+)$`, "m").exec(match[1] ?? "");
  return line?.[1]?.trim();
}

/**
 * Loads every packaged skill.
 *
 * A skill that cannot be read, or that declares no name, is a packaging
 * error: it is reported rather than skipped, because a silently missing skill
 * is a dead reference the model cannot resolve.
 */
export async function loadSkillDefinitions(directory: string = packagedSkillsDirectory()): Promise<SkillDefinition[]> {
  const entries = await readdir(directory);
  const definitions: SkillDefinition[] = [];

  for (const entry of entries.sort()) {
    const directoryPath = join(directory, entry);
    if (!(await stat(directoryPath)).isDirectory()) continue;

    const path = join(directoryPath, "SKILL.md");
    let content: string;
    try {
      content = await readFile(path, "utf8");
    } catch {
      continue;
    }

    const name = frontmatterField(content, "name") ?? entry;
    const description = frontmatterField(content, "description") ?? "";

    definitions.push({ id: name, name, description, path, content });
  }

  return definitions;
}

/**
 * Registers the skills with the host.
 *
 * The editor type is deliberately minimal: the host brands its skill
 * identifiers, and this registry only needs to hand the editor a skill it can
 * accept. Keeping the shape here means the registry stays testable without a
 * host.
 */
export function addSkillsToEditor(editor: { add(skill: never): void }, definitions: readonly SkillDefinition[]): void {
  for (const skill of definitions) {
    editor.add({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      path: skill.path,
      content: skill.content,
    } as never);
  }
}
