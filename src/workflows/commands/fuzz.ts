import { hf_run_fuzz, type FuzzMode } from "../../tools/fuzz.js";
import { rootOf } from "./shared.js";

export async function runFuzzCommand(options: { target: string; mode?: FuzzMode; approveDeep?: boolean; json?: boolean }) {
  const fuzz = await hf_run_fuzz({
    targetDir: rootOf(options.target),
    ...(options.mode === undefined ? {} : { mode: options.mode }),
    ...(options.approveDeep === undefined ? {} : { approveDeep: options.approveDeep })
  });
  return { ok: fuzz.ok, command: "hf-fuzz" as const, fuzz, nextAction: fuzz.status === "rejected" ? "Deep fuzz requires explicit approval." : "Review fuzz evidence." };
}
