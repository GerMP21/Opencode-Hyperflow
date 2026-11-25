import { splitShellSegments, tokenizeCommand } from "./segments.js";
import { classifySegment } from "./rules.js";
import { SEVERITY, result, type ClassifiedCommand } from "./types.js";
import { stripWrappers } from "./wrappers.js";

/**
 * Classifies a shell command by its parsed operation. The result is the most
 * severe operation found across composed segments and indirect forms.
 */
export function classifyCommand(command: string): ClassifiedCommand {
  return classifyRaw(command, 0);
}

function classifyRaw(command: string, depth: number): ClassifiedCommand {
  if (depth > 3) return result("shell", null, null);

  let selected: ClassifiedCommand = result("read", null, null);
  const consider = (candidate: ClassifiedCommand): void => {
    if (SEVERITY[candidate.operation] > SEVERITY[selected.operation]) selected = candidate;
  };

  for (const segment of splitShellSegments(command)) {
    consider(classifySegment(depth, classifyRaw, stripWrappers(tokenizeCommand(segment))));
  }

  // Command substitution can hide a deploy from the outer tokenizer.
  for (const match of command.matchAll(/\$\(([^()]*)\)/g)) {
    if (match[1] !== undefined) consider(classifyRaw(match[1], depth + 1));
  }
  for (const match of command.matchAll(/`([^`]*)`/g)) {
    if (match[1] !== undefined) consider(classifyRaw(match[1], depth + 1));
  }

  return selected;
}

/** True when a command resolves to a deployment operation. */
export function isDeployCommand(command: string): boolean {
  return classifyCommand(command).operation === "deploy";
}
