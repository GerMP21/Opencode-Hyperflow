import { ArtifactRepository } from "../../core/artifacts/index.js";
import { hf_select_tests } from "../../tools/testing.js";
import { rootOf } from "./shared.js";

export async function runTestmapCommand(options: { target: string; json?: boolean }) {
  const root = rootOf(options.target);
  const tests = await hf_select_tests({ targetDir: root });
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const next = state === null ? null : await repository.writeState({ ...state, phase: "TEST_STRATEGY_READY", updatedAt: new Date().toISOString() });
  return { ok: true, command: "hf-testmap" as const, tests, kernel: { phaseAfter: "TEST_STRATEGY_READY", state: next } };
}
