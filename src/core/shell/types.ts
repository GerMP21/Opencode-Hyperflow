import type { PermissionOperation } from "../../core/permissions.js";

/** One command resolved to the operation its grant would cover. */
export interface ClassifiedCommand {
  readonly operation: PermissionOperation;
  readonly executable: string | null;
  readonly subcommand: string | null;
}

/** Recurses into a nested command (`sh -c`, `eval`, `find -exec`, substitutions). */
export type Recurse = (command: string, depth: number) => ClassifiedCommand;

/** Most severe operation wins across composed segments and nested commands. */
export const SEVERITY: Record<PermissionOperation, number> = {
  deploy: 10,
  "dependency-install": 6,
  migration: 6,
  "delete-files": 6,
  commit: 6,
  "edit-app-code": 4,
  "edit-hyperflow": 4,
  shell: 3,
  read: 1
};

export function result(operation: PermissionOperation, executable: string | null, subcommand: string | null): ClassifiedCommand {
  return { operation, executable, subcommand };
}

export function basenameOf(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}
