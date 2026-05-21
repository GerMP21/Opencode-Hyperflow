import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

export async function canonicalRoot(path: string): Promise<string> {
  return realpath(path);
}

export function assertSafeRelativePath(path: string): string {
  if (path.length === 0 || isAbsolute(path) || /^[A-Za-z]:/.test(path) || path.includes("\\")) {
    throw new Error(`Unsafe installer path: ${path}`);
  }

  const parts = path.split("/");
  if (parts.some((part) => part.length === 0 || part === "." || part === "..")) {
    throw new Error(`Unsafe installer path: ${path}`);
  }

  return parts.join("/");
}

export function resolveSafePath(root: string, relativePath: string): string {
  const safePath = assertSafeRelativePath(relativePath);
  const resolved = resolve(root, ...safePath.split("/"));
  if (!isInsideRoot(root, resolved)) {
    throw new Error(`Installer path escapes target root: ${relativePath}`);
  }

  return resolved;
}

export function relativeToRoot(root: string, path: string): string {
  const relativePath = relative(root, path).split(sep).join("/");
  return assertSafeRelativePath(relativePath);
}

export async function assertNoSymlinkPath(root: string, path: string): Promise<void> {
  if (!isInsideRoot(root, path)) {
    throw new Error(`Installer path escapes target root: ${path}`);
  }

  const relativePath = relativeToRoot(root, path);
  let current = root;
  for (const part of relativePath.split("/")) {
    current = join(current, part);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink()) {
        throw new Error(`Refusing to follow symlink during install: ${current}`);
      }
    } catch (error) {
      if (isFileNotFoundError(error)) {
        return;
      }

      throw error;
    }
  }
}

export function isInsideRoot(root: string, path: string): boolean {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(path);
  return resolvedPath === resolvedRoot || resolvedPath.startsWith(`${resolvedRoot}${sep}`);
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
