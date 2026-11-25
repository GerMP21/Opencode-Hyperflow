/**
 * Agent permission posture.
 *
 * The default posture is `read: allow`, `edit: ask`, `bash: ask`. An agent may
 * narrow it (read-only agents deny edits); it may not widen it. This module
 * parses the frontmatter permission block and returns every declaration that
 * asks for more, so the installer, doctor, release gate, and inventory test can
 * reject the same files with the same message.
 *
 * The parser is intentionally tolerant about form and strict about meaning:
 * block or flow style, any indentation, quoted values, and trailing comments
 * are accepted; a declaration it cannot interpret is a violation rather than a
 * skip, because the host would still enforce it.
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
  /** Present when the declaration could not be interpreted at all. */
  readonly reason?: string;
}

type PermissionValue = string | Record<string, string>;

interface PermissionEntry {
  readonly key: string;
  readonly value: string;
  readonly indent: number;
}

export interface AgentPermissionInspection {
  readonly edit: PermissionValue | null;
  readonly bash: PermissionValue | null;
  /** Present when the permission block could not be interpreted. */
  readonly error: string | null;
}

/** Parses the `permission` block. Only `edit` and `bash` are returned. */
export function parseAgentPermissions(content: string): { edit: PermissionValue | null; bash: PermissionValue | null } {
  const inspection = inspectAgentPermissions(content);
  return { edit: inspection.edit, bash: inspection.bash };
}

export function inspectAgentPermissions(content: string): AgentPermissionInspection {
  const frontmatter = extractFrontmatter(content);
  if (frontmatter === null) return { edit: null, bash: null, error: null };

  const lines = frontmatter.split(/\r?\n/);
  const permissionIndex = lines.findIndex((line) => /^\s*permission:\s*(.*)$/.test(stripComment(line)));
  if (permissionIndex === -1) return { edit: null, bash: null, error: null };

  const permissionLine = lines[permissionIndex] ?? "";
  const match = /^(\s*)permission:\s*(.*)$/.exec(stripComment(permissionLine));
  if (match === null) return { edit: null, bash: null, error: "the permission declaration could not be read" };
  const baseIndent = (match[1] ?? "").length;
  const inlineValue = (match[2] ?? "").trim();

  let entries: PermissionEntry[];
  if (inlineValue !== "") {
    if (!inlineValue.startsWith("{") || !inlineValue.endsWith("}")) {
      return { edit: null, bash: null, error: "the permission declaration is not a block or flow map" };
    }
    entries = parseFlowMap(inlineValue, baseIndent + 2);
    if (entries.length === 0 && inlineValue.replace(/[{}]/g, "").trim() !== "") {
      return { edit: null, bash: null, error: "the permission map could not be parsed" };
    }
  } else {
    entries = [];
    for (let index = permissionIndex + 1; index < lines.length; index += 1) {
      const raw = lines[index] ?? "";
      if (raw.trim() === "" || raw.trim().startsWith("#")) continue;
      const indent = (/^\s*/.exec(raw)?.[0] ?? "").length;
      if (indent <= baseIndent) break;
      const entryMatch = /^\s+([^:]+?):\s*(.*?)\s*$/.exec(stripComment(raw));
      if (entryMatch === null || entryMatch[1] === undefined || entryMatch[2] === undefined) {
        return { edit: null, bash: null, error: "a permission entry could not be parsed" };
      }
      entries.push({ key: unquote(entryMatch[1]), value: entryMatch[2], indent });
    }
  }

  if (entries.length === 0) return { edit: null, bash: null, error: "the permission block has no entries" };

  const read = (key: "edit" | "bash"): { value: PermissionValue | null; error: string | null } => {
    const minimum = Math.min(...entries.map((candidate) => candidate.indent));
    const entry = entries.find((candidate) => candidate.indent === minimum && candidate.key === key);
    if (entry === undefined) return { value: null, error: null };
    const value = stripComment(entry.value).trim();
    if (value.startsWith("{")) {
      if (!value.endsWith("}")) return { value: null, error: "an inline permission map is not closed" };
      const map = parseFlowMap(value, entry.indent + 2);
      if (map.length === 0 && value.replace(/[{}]/g, "").trim() !== "") {
        return { value: null, error: "a permission map could not be parsed" };
      }
      return { value: Object.fromEntries(map.map((candidate) => [candidate.key, unquote(candidate.value)])), error: null };
    }
    if (value !== "") return { value: unquote(value), error: null };

    const nested: Record<string, string> = {};
    const entryIndex = entries.indexOf(entry);
    for (let index = entryIndex + 1; index < entries.length; index += 1) {
      const child = entries[index];
      if (child === undefined || child.indent <= entry.indent) break;
      nested[child.key] = unquote(stripComment(child.value).trim());
    }
    if (Object.keys(nested).length === 0) return { value: null, error: "an empty permission declaration has no value" };
    return { value: nested, error: null };
  };

  const edit = read("edit");
  const bash = read("bash");
  const error = edit.error ?? bash.error;
  if (error !== null) return { edit: null, bash: null, error };
  return { edit: edit.value, bash: bash.value, error: null };
}

/** Every declaration that widens the posture beyond `ask`/`deny`. */
export function validateAgentPosture(assets: readonly AgentAsset[]): AgentPostureViolation[] {
  const violations: AgentPostureViolation[] = [];
  for (const asset of assets) {
    const inspection = inspectAgentPermissions(asset.content);
    if (inspection.error !== null) {
      violations.push({ file: asset.path, key: "edit", value: "unparseable", reason: inspection.error });
      continue;
    }
    for (const key of ["edit", "bash"] as const) {
      const value = inspection[key];
      if (value === null) continue;
      if (typeof value === "string") {
        if (!isDecision(value)) {
          violations.push({ file: asset.path, key, value, reason: `"${value}" is not one of ask or deny` });
        } else if (value === "allow") {
          violations.push({ file: asset.path, key, value });
        }
        continue;
      }
      for (const [scope, decision] of Object.entries(value)) {
        if (!isDecision(decision)) {
          violations.push({ file: asset.path, key, value: scope, reason: `"${decision}" is not one of ask or deny` });
        } else if (decision === "allow") {
          violations.push({ file: asset.path, key, value: scope });
        }
      }
    }
  }
  return violations;
}

/** A one-line message for a violation, used by installer/doctor output. */
export function describePostureViolation(violation: AgentPostureViolation): string {
  if (violation.reason !== undefined) {
    return `${violation.file}: ${violation.key} permission rejected: ${violation.reason}`;
  }
  return `${violation.file}: ${violation.key} grants "allow"${violation.value === "*" ? " for *" : ` for ${violation.value}`}; the posture permits only ask or deny`;
}

function isDecision(value: string): boolean {
  return value === "allow" || value === "ask" || value === "deny";
}

function extractFrontmatter(content: string): string | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  return match?.[1] ?? null;
}

/** Removes an unquoted trailing `# comment`. */
function stripComment(value: string): string {
  let quote: "'" | '"' | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? "";
    if (quote !== null) {
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }
    if (character === "#" && (index === 0 || /\s/.test(value[index - 1] ?? ""))) {
      return value.slice(0, index);
    }
  }
  return value;
}

function parseFlowMap(value: string, indent: number): PermissionEntry[] {
  const body = value.trim().replace(/^\{/, "").replace(/\}$/, "");
  const parts: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  for (const character of body) {
    if (quote !== null) {
      current += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      current += character;
      continue;
    }
    if (character === ",") {
      parts.push(current);
      current = "";
      continue;
    }
    current += character;
  }
  if (current.trim() !== "") parts.push(current);

  const entries: PermissionEntry[] = [];
  for (const part of parts) {
    const separator = part.indexOf(":");
    if (separator === -1) continue;
    entries.push({
      key: unquote(stripComment(part.slice(0, separator)).trim()),
      value: stripComment(part.slice(separator + 1)).trim(),
      indent
    });
  }
  return entries;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed.slice(1, -1);
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) return trimmed.slice(1, -1);
  return trimmed;
}
