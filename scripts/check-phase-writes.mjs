#!/usr/bin/env node
/**
 * Fails when a workflow `phase` is written outside `src/core/`.
 *
 * Only the workflow kernel (`src/core/workflow`) may assign `state.phase`.
 * This check inspects source files for a `phase` property that flows into a
 * `writeState(...)` call, and for direct `state.phase = ...` assignments. It
 * does not flag the phase enum, phase types, or read-only `phase` fields.
 *
 * Usage: node scripts/check-phase-writes.mjs [--root .]
 */
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const root = resolve(process.argv[2] ?? ".");
const sourceRoot = join(root, "src");

/**
 * `src/core` is the kernel itself — the only legal writer of the phase.
 */
const excludedDirectories = new Set(["core"]);

// There is no allowlist. The tool-layer files that once wrote the phase
// directly were moved onto the kernel, so any write outside src/core fails.
const offenses = [];
for (const file of await walk(sourceRoot)) {
  const path = relative(root, file);
  const content = await readFile(file, "utf8");
  for (const line of findPhaseWrites(content)) offenses.push({ path, line });
}

if (offenses.length === 0) {
  console.log("check:phases — no direct phase writes outside src/core found.");
  process.exit(0);
}

console.error("check:phases — direct workflow phase writes found outside src/core:\n");
for (const offense of offenses) {
  console.error(`  ${offense.path}:${String(offense.line)}  phase is written outside the workflow kernel`);
}
console.error(
  "\nOnly the workflow kernel may write the phase. Request a transition with kernel.execute()/kernel.check() instead.\n"
);
process.exit(1);

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error && error.code === "ENOENT") return [];
    throw error;
  });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (excludedDirectories.has(entry.name)) continue;
      files.push(...(await walk(join(directory, entry.name))));
      continue;
    }
    if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
      files.push(join(directory, entry.name));
    }
  }
  return files;
}

/**
 * Returns 1-based line numbers for phase writes in `content`.
 * Handles both `writeState({ ...state, phase: X })` and
 * `const nextState = { ...state, phase: X }; writeState(nextState)`.
 */
function findPhaseWrites(content) {
  const lines = new Set();
  const stripped = stripComments(content);

  // Direct assignment: state.phase = ...
  for (const match of stripped.matchAll(/\.phase\s*=(?!=)/g)) {
    lines.add(lineAt(content, match.index ?? 0));
  }

  for (const match of stripped.matchAll(/\bwriteState\s*\(/g)) {
    const open = stripped.indexOf("(", match.index ?? 0);
    const argument = balanced(stripped, open);
    if (argument === null) continue;
    // `argument.text` includes the surrounding parentheses; inspect the inside.
    const inner = argument.text.slice(1, -1);
    const start = argument.start + 1;
    const trimmed = inner.trim();
    if (trimmed === "") continue;

    if (trimmed.startsWith("{")) {
      collectPhaseKeys(stripped, start + inner.indexOf("{"), lines, content);
      continue;
    }

    const identifier = /^([A-Za-z_$][\w$]*)$/.exec(trimmed);
    if (identifier === null) continue;
    for (const declaration of findObjectDeclarations(stripped, identifier[1])) {
      collectPhaseKeys(stripped, declaration, lines, content);
    }
  }

  return [...lines].sort((a, b) => a - b);
}

function collectPhaseKeys(stripped, objectStart, lines, content) {
  const object = balanced(stripped, objectStart, "{", "}");
  if (object === null) return;
  for (const match of object.text.matchAll(/(?:^|[,{]\s*)phase\s*:/g)) {
    lines.add(lineAt(content, object.start + (match.index ?? 0)));
  }
}

function findObjectDeclarations(stripped, identifier) {
  const escaped = identifier.replace(/[$]/g, "\\$");
  const pattern = new RegExp(`(?:const|let|var)\\s+${escaped}\\s*(?::[^=]+)?=\\s*\\{`, "g");
  const starts = [];
  for (const match of stripped.matchAll(pattern)) {
    const brace = stripped.indexOf("{", match.index ?? 0);
    if (brace !== -1) starts.push(brace);
  }
  return starts;
}

/** Returns the balanced substring beginning at `start` (inclusive). */
function balanced(text, start, open = "(", close = ")") {
  if (text[start] !== open) return null;
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) return { text: text.slice(start, index + 1), start };
    }
  }
  return null;
}

/** Replaces comment contents with spaces while preserving offsets and newlines. */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (comment) => comment.replace(/[^\n]/g, " "));
}

function lineAt(content, index) {
  let line = 1;
  for (let cursor = 0; cursor < index && cursor < content.length; cursor += 1) {
    if (content[cursor] === "\n") line += 1;
  }
  return line;
}
