/**
 * Agent permission posture.
 *
 * The default posture is `read: allow`, `edit: ask`, `bash: ask`. An agent may
 * narrow it (read-only agents deny edits); it may not widen it. This module
 * parses the frontmatter permission block and returns every declaration that
 * asks for more, so the installer, doctor, release gate, and inventory test can
 * reject the same files with the same message.
 */

export interface AgentAsset {
  /** The file name or path, used in the violation message. */
  readonly path: string;
  readonly content: string;
}

export interface AgentPostureViolation {
  readonly file: string;
  readonly key: "edit" | "bash";
  readonly value: string;
}

type PermissionValue = string | Record<string, string>;

/**
 * Parses the `permission` block of an agent's frontmatter. Only the `edit` and
 * `bash` entries are returned; other keys are irrelevant to the posture.
 */
export function parseAgentPermissions(content: string): { edit: PermissionValue | null; bash: PermissionValue | null } {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (frontmatter === null) return { edit: null, bash: null };

  const lines = (frontmatter[1] ?? "").split(/\r?\n/);
  const start = lines.findIndex((line) => /^permission:\s*$/.test(line));
  if (start === -1) return { edit: null, bash: null };

  const block: Array<{ key: string; value: string; indent: number }> = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (line.trim() === "") continue;
    const indentation = /^ */.exec(line)?.[0].length ?? 0;
    if (indentation === 0) break;
    const match = /^\s+(.+?):\s*(.*?)\s*$/.exec(line);
    if (match === null || match[1] === undefined || match[2] === undefined) continue;
    block.push({ key: unquote(match[1]), value: unquote(match[2]), indent: indentation });
  }

  const read = (key: "edit" | "bash"): PermissionValue | null => {
    const entry = block.find((candidate) => candidate.indent === 2 && candidate.key === key);
    if (entry === undefined) return null;
    if (entry.value !== "") return entry.value;
    const nested: Record<string, string> = {};
    const baseIndent = entry.indent;
    const position = block.indexOf(entry);
    for (let index = position + 1; index < block.length; index += 1) {
      const child = block[index];
      if (child === undefined || child.indent <= baseIndent) break;
      nested[child.key] = child.value;
    }
    return nested;
  };

  return { edit: read("edit"), bash: read("bash") };
}

/** Every declaration that widens the posture beyond `ask`/`deny`. */
export function validateAgentPosture(assets: readonly AgentAsset[]): AgentPostureViolation[] {
  const violations: AgentPostureViolation[] = [];
  for (const asset of assets) {
    const permissions = parseAgentPermissions(asset.content);
    for (const key of ["edit", "bash"] as const) {
      const value = permissions[key];
      if (value === null) continue;
      if (typeof value === "string") {
        if (value === "allow") violations.push({ file: asset.path, key, value });
        continue;
      }
      for (const [scope, decision] of Object.entries(value)) {
        if (decision === "allow") violations.push({ file: asset.path, key, value: scope });
      }
    }
  }
  return violations;
}

/** A one-line message for a violation, used by installer/doctor output. */
export function describePostureViolation(violation: AgentPostureViolation): string {
  return `${violation.file}: ${violation.key} grants "allow"${violation.value === "*" ? " for *" : ` for ${violation.value}`}; the posture permits only ask or deny`;
}

function unquote(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1);
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1);
  return value;
}
