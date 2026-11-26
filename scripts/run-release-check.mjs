#!/usr/bin/env node
/**
 * Runs the release qualification without touching the repository.
 *
 * 1. Builds the package, because the qualification script is type-checked
 *    against the package's own emitted declarations (`dist/**\/*.d.ts`) — a
 *    stale build would check the call sites against stale signatures.
 * 2. Compiles `scripts/release-check.ts` into a fresh temporary directory.
 * 3. Runs it from there, passing the project root explicitly, and forwards
 *    every argument (`--json`, `--evidence <path>`, `--keep-fixtures`).
 * 4. Removes the compiled output.
 *
 * Nothing is written into the working tree except `dist/`, which is ignored.
 */
import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function run(command, args, env = process.env) {
  return new Promise((resolveRun) => {
    const child = spawn(command, args, { cwd: root, env, stdio: "inherit", shell: process.platform === "win32" });
    child.on("close", (code) => resolveRun(code ?? 1));
    child.on("error", () => resolveRun(1));
  });
}

const build = await run("npm", ["run", "build", "--silent"]);
if (build !== 0) {
  console.error("release-check: npm run build failed; the qualification was not run.");
  process.exit(build);
}

const outDir = await mkdtemp(join(tmpdir(), "hyperflow-release-runner-"));
let exitCode = 1;
try {
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
  const compiled = await run(process.execPath, [
    tsc, "--pretty", "false", "--target", "ES2022", "--module", "NodeNext", "--moduleResolution", "NodeNext",
    "--types", "node", "--strict", "--skipLibCheck", "--noUnusedLocals", "--outDir", outDir,
    "scripts/release-check.config.ts", "scripts/release-check.ts"
  ]);
  if (compiled !== 0) {
    console.error("release-check: the qualification script does not type-check against the built package.");
    exitCode = compiled;
  } else {
    // The compiled helpers import these shared runtime modules by relative path.
    for (const shared of ["npm-invocation.mjs"]) {
      await copyFile(join(root, "scripts", shared), join(outDir, shared));
    }
    exitCode = await run(process.execPath, [join(outDir, "release-check.js"), ...process.argv.slice(2)], { ...process.env, HYPERFLOW_RELEASE_ROOT: root });
  }
} finally {
  await rm(outDir, { recursive: true, force: true });
}
process.exit(exitCode);
