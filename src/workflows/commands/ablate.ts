import { hf_run_ablation } from "../../tools/ablation.js";
import { rootOf } from "./shared.js";

export async function runAblateCommand(options: { target: string; ablationTarget: string; targetFile: string; find: string; replace: string; command?: string | null; json?: boolean }) {
  const ablation = await hf_run_ablation({
    targetDir: rootOf(options.target),
    target: options.ablationTarget,
    targetFile: options.targetFile,
    find: options.find,
    replace: options.replace,
    ...(options.command === undefined ? {} : { command: options.command })
  });
  return { ok: ablation.ok, command: "hf-ablate" as const, ablation };
}
