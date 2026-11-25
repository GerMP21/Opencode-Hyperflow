import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Makes `opencode-hyperflow` resolvable from a fixture project.
 *
 * The installer and `doctor` resolve the package from the installed plugin
 * directory, so a fixture that expects a healthy install needs the dependency
 * present exactly as a real project would have it. A minimal manifest is
 * enough: the check resolves `<package>/package.json`, which the published
 * export map exposes.
 */
export async function provideResolvablePackage(root: string): Promise<void> {
  const directory = join(root, "node_modules", "opencode-hyperflow");
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "package.json"), "{\"name\":\"opencode-hyperflow\",\"version\":\"0.1.0\"}\n", "utf8");
}

/** Removes the fixture dependency so the resolution check fails. */
export async function removeResolvablePackage(root: string): Promise<void> {
  await rm(join(root, "node_modules", "opencode-hyperflow"), { recursive: true, force: true });
}
