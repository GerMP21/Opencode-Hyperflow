/**
 * Public surface for shell-command classification.
 *
 * The implementation lives under `src/core/shell/`: segmentation, launcher stripping,
 * per-ecosystem rules, and the recursive composer. This module exists so the
 * plugin, the guard, and the tests keep one import path.
 */

export { classifyCommand, isDeployCommand } from "../core/shell/classify.js";
export { splitShellSegments, tokenizeCommand } from "../core/shell/segments.js";
export { isDeployScriptName } from "../core/shell/rules.js";
export type { ClassifiedCommand } from "../core/shell/types.js";
