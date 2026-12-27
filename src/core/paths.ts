import { isAbsolute, relative, resolve, sep } from "node:path";

/** Artifacts, evidence and globs use `/` on every platform. */
export function toPosixPath(path: string): string {
  return sep === "\\" ? path.replaceAll("\\", "/") : path;
}

export function relativePosix(from: string, to: string): string {
  return toPosixPath(relative(from, to));
}

/** True when `candidate` is `root` or sits below it, whatever the platform separator. */
export function isInsideDirectory(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}
