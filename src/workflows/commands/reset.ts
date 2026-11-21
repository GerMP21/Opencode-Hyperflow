import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";

import { ArtifactRepository, atomicWriteFile } from "../../core/artifacts/index.js";
import { createInitialState } from "../../core/schemas/index.js";
import { requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { projectName, rootOf } from "./shared.js";

export async function runResetCommand(options: { target: string; mode: "soft" | "task" | "full"; approve?: boolean; json?: boolean }) {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  await mkdir(join(root, ".hyperflow", "backups"), { recursive: true });
  if (options.mode === "soft") {
    const audit = join(root, ".hyperflow", "audit.log");
    const backupPath = await backupFile(audit, root).catch(() => null);
    await rm(audit, { force: true });
    return { ok: true, command: "hf-reset" as const, mode: options.mode, backupPath };
  }
  if (options.mode === "task") {
    const backupPath = await backupFile(join(root, ".hyperflow", "state.json"), root);
    const state = await repository.readState();
    if (state !== null) await repository.writeState({ ...state, currentTaskId: null, updatedAt: new Date().toISOString() });
    return { ok: true, command: "hf-reset" as const, mode: options.mode, backupPath };
  }
  if (options.approve !== true) return { ok: false, command: "hf-reset" as const, mode: options.mode, message: "Full reset requires approval." };
  const backupPath = await backupFile(join(root, ".hyperflow", "state.json"), root);
  const transition = await requestPhaseTransition(
    root,
    { command: "hf-reset", targetPhase: "INITIALIZED", operations: ["read", "edit-hyperflow"] },
    () => {
      const fresh = createInitialState(projectName(root));
      return { state: { ...fresh, project: { ...fresh.project, root } } };
    }
  );
  return { ok: transition.ok, command: "hf-reset" as const, mode: options.mode, backupPath, blockers: transition.blockers, kernel: { phaseAfter: transition.phaseAfter, state: transition.state } };
}

async function backupFile(path: string, root: string): Promise<string> {
  await stat(path);
  const backupPath = join(root, ".hyperflow", "backups", `${path.split("/").at(-1) ?? "artifact"}.${Date.now()}.bak`);
  await atomicWriteFile(backupPath, await readFile(path, "utf8"));
  return backupPath;
}
