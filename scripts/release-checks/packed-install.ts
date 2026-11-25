import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { assert, assertExit, assertJsonOk, parseJson, relativeFiles } from "./helpers.js";
import type { ReleaseContext } from "./types.js";

export async function packedInstallResolvesAndLoads(ctx: ReleaseContext): Promise<string> {
  const { root } = ctx;
  // Mirror the documented flow without a registry: the packed tarball is
  // materialised under the project's node_modules, then the installed CLI
  // performs the install, then the host's entry is imported.
  const workspace = await ctx.fixture("packed-install");
  const project = join(workspace, "project");
  await mkdir(project, { recursive: true });
  await writeFile(join(project, "package.json"), JSON.stringify({ name: "packed-install", private: true }, null, 2));

  const packed = await ctx.run("npm", ["pack", "--json", "--pack-destination", workspace], root);
  assertExit(packed, 0, "npm pack");
  const packedJson = parseJson(packed.stdout) as Array<{ filename: string }> | Record<string, { filename: string }>;
  const packedEntry = Array.isArray(packedJson) ? packedJson[0] : Object.values(packedJson)[0];
  const filename = packedEntry?.filename;
  assert(typeof filename === "string" && filename.length > 0, `npm pack did not report a tarball: ${packed.stdout}`);
  const expected = await packedFileList(ctx);
  const first = await materializePackedInstall(ctx, project, workspace, filename);

  assert(
    JSON.stringify(first.files) === JSON.stringify([...expected].sort()),
    `The materialised file set differs from the pack list: ${first.mode} produced ${String(first.files.length)} files, the pack list has ${String(expected.length)}.`
  );

  const installedCli = join(project, "node_modules", "opencode-hyperflow", "dist", "cli.js");
  assert(existsSync(installedCli), "The installed tarball does not contain dist/cli.js.");
  assertJsonOk(await ctx.run(process.execPath, [installedCli, "install", "--target", project, "--json"], project), true, "packed package install");

  const entry = join(project, ".opencode", "plugins", "hyperflow", "index.js");
  const script = `import(${JSON.stringify(pathToFileURL(entry).href)}).then((module)=>{const plugin=module.default;if(!plugin||plugin.id!=="hyperflow"||typeof plugin.setup!=="function")process.exit(2)}).catch((error)=>{console.error(error.message);process.exit(3)})`;
  assertExit(await ctx.run(process.execPath, ["--input-type=module", "-e", script], project), 0, "installed shim import");

  // The same tarball must produce the same installed file set every time.
  const secondProject = join(workspace, "project-2");
  await mkdir(secondProject, { recursive: true });
  const second = await materializePackedInstall(ctx, secondProject, workspace, filename);
  assert(
    JSON.stringify(first.files) === JSON.stringify(second.files),
    "Two materialisations of the same tarball produced different file sets."
  );

  return `The packed tarball materialises locally (${first.mode}), the installed CLI completes, and the installed shim imports the hyperflow plugin definition.`;
}

/** The file list npm would publish, relative to the package root. */

async function packedFileList(ctx: ReleaseContext): Promise<string[]> {
  const { root } = ctx;
  const result = await ctx.run("npm", ["pack", "--dry-run", "--json"], root);
  assertExit(result, 0, "npm pack --dry-run");
  const parsed = parseJson(result.stdout) as Array<{ files: Array<{ path: string }> }> | Record<string, { files: Array<{ path: string }> }>;
  const entry = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
  return (entry?.files ?? []).map((file) => file.path).sort();
}

/**
 * Puts the packed package under the temp project's node_modules and links the
 * direct runtime dependencies from the checkout. `tar` is used when available;
 * otherwise the pack list is copied, which is the same file set without a
 * network or a cache.
 */

async function materializePackedInstall(ctx: ReleaseContext, project: string, workspace: string, filename: string): Promise<{ files: string[]; mode: "tar" | "copy" }> {
  const { root } = ctx;
  const nodeModules = join(project, "node_modules");
  const destination = join(nodeModules, "opencode-hyperflow");
  await mkdir(nodeModules, { recursive: true });
  await rm(destination, { recursive: true, force: true });

  const extract = join(workspace, `extract-${String(Date.now())}-${Math.random().toString(36).slice(2, 7)}`);
  await mkdir(extract, { recursive: true });
  let mode: "tar" | "copy" = "tar";
  try {
    const tar = await ctx.run("tar", ["-xzf", join(workspace, filename), "-C", extract], workspace);
    if (tar.code !== 0 || !existsSync(join(extract, "package", "package.json"))) mode = "copy";
    else await rename(join(extract, "package"), destination);
  } catch {
    mode = "copy";
  }

  if (mode === "copy") {
    const files = await packedFileList(ctx);
    await mkdir(destination, { recursive: true });
    for (const file of files) {
      const target = join(destination, file);
      await mkdir(dirname(target), { recursive: true });
      await cp(join(root, file), target);
    }
  } else {
    const manifest = JSON.parse(await readFile(join(destination, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      const from = join(root, "node_modules", dependency);
      const to = join(nodeModules, dependency);
      await mkdir(dirname(to), { recursive: true });
      await rm(to, { recursive: true, force: true });
      try {
        await symlink(from, to, "dir");
      } catch {
        // A Windows runner may refuse a directory symlink; a copy is the same
        // dependency graph for this check.
        await cp(from, to, { recursive: true });
      }
    }
  }
  await rm(extract, { recursive: true, force: true });
  return { files: await relativeFiles(destination), mode };
}