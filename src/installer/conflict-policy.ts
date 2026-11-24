import { readFile } from "node:fs/promises";
import { z } from "zod";

import { MANAGED_MARKER, digestManagedContent } from "./template-renderer.js";

export const ConflictPolicyInputSchema = z.object({
  path: z.string().min(1),
  desiredContent: z.string(),
  desiredVersion: z.number().int().min(1),
  force: z.boolean().default(false)
}).strict();

export type ConflictPolicyInput = z.infer<typeof ConflictPolicyInputSchema>;

export type ConflictDecision =
  | { action: "create"; path: string; reason: "missing" }
  | { action: "skip"; path: string; reason: "identical" | "managed-newer" }
  | { action: "overwrite"; path: string; reason: "managed-older" | "forced-managed-same-version" | "forced-user-file" | "forced-edited-file" }
  | { action: "edited"; path: string; reason: "edited-managed"; existingVersion: number | null; desiredVersion: number }
  | { action: "conflict"; path: string; reason: "managed-same-or-newer" | "user-file"; existingVersion: number | null; desiredVersion: number };

export async function decideFileConflict(input: ConflictPolicyInput): Promise<ConflictDecision> {
  const parsed = ConflictPolicyInputSchema.parse(input);
  const existingContent = await readFile(parsed.path, "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      return null;
    }

    throw error;
  });

  if (existingContent === null) {
    return { action: "create", path: parsed.path, reason: "missing" };
  }

  if (existingContent === parsed.desiredContent) {
    return { action: "skip", path: parsed.path, reason: "identical" };
  }

  const existingVersion = managedVersion(existingContent);
  if (existingVersion === null) {
    if (parsed.force) {
      return { action: "overwrite", path: parsed.path, reason: "forced-user-file" };
    }

    return { action: "conflict", path: parsed.path, reason: "user-file", existingVersion, desiredVersion: parsed.desiredVersion };
  }

  const existingHash = managedHash(existingContent);
  if (existingHash !== null && existingHash !== digestManagedContent(existingContent)) {
    if (parsed.force) {
      return { action: "overwrite", path: parsed.path, reason: "forced-edited-file" };
    }

    return { action: "edited", path: parsed.path, reason: "edited-managed", existingVersion, desiredVersion: parsed.desiredVersion };
  }

  if (existingVersion < parsed.desiredVersion) {
    return { action: "overwrite", path: parsed.path, reason: "managed-older" };
  }

  if (existingVersion > parsed.desiredVersion) {
    return { action: "skip", path: parsed.path, reason: "managed-newer" };
  }

  if (parsed.force) {
    return { action: "overwrite", path: parsed.path, reason: "forced-managed-same-version" };
  }

  return { action: "conflict", path: parsed.path, reason: "managed-same-or-newer", existingVersion, desiredVersion: parsed.desiredVersion };
}

export function managedVersion(content: string): number | null {
  const markerMatch = new RegExp(`${MANAGED_MARKER}\\s+version=(\\d+)`).exec(content);
  if (markerMatch?.[1] !== undefined) {
    return Number.parseInt(markerMatch[1], 10);
  }

  try {
    const parsed = JSON.parse(content) as Record<string, unknown>;
    const marker = parsed[MANAGED_MARKER];
    if (typeof marker === "object" && marker !== null && "version" in marker && typeof marker.version === "number") {
      return marker.version;
    }
  } catch {
    return null;
  }

  return null;
}

export function managedHash(content: string): string | null {
  const markerMatch = new RegExp(`${MANAGED_MARKER}[^\\n]*?hash=([0-9a-f]+)`).exec(content);
  return markerMatch?.[1] ?? null;
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
