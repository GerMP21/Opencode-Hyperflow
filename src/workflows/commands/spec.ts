import { join } from "node:path";

import { atomicWriteFile } from "../../core/artifacts/index.js";
import { checkPhaseTransition, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { hf_atomize_prd, hf_write_atomic_spec, parsePrdSections } from "../../tools/prd.js";
import { rootOf } from "./shared.js";

export interface SpecCommandOptions { target: string; prd?: string; text?: string; json?: boolean }

export async function runSpecCommand(options: SpecCommandOptions) {
  const root = rootOf(options.target);
  const text = options.text ?? options.prd ?? "";
  if (text.trim() === "") throw new Error("hf-spec requires PRD text.");

  const preflight = await checkPhaseTransition(root, { command: "hf-spec", targetPhase: "SPEC_DRAFTED", operations: ["read", "edit-hyperflow"] });
  if (!preflight.ok) {
    return { ok: false, command: "hf-spec" as const, snippetPath: null, atomization: null, specs: [], questions: [], decisions: [], blockers: preflight.blockers, kernel: { phaseAfter: preflight.phaseAfter, state: null } };
  }

  const snippetPath = join(root, ".hyperflow", "prd", `snippet-${Date.now()}.md`);
  await atomicWriteFile(snippetPath, text.endsWith("\n") ? text : `${text}\n`);
  const sections = parsePrdSections(text, snippetPath.replace(`${root}/`, ""));
  const atomization = await hf_atomize_prd({ targetDir: root, sourcePath: snippetPath, sourceRelativePath: snippetPath.replace(`${root}/`, ""), raw: text, sections });
  if (atomization.specs.length < 2) {
    await hf_write_atomic_spec({ targetDir: root, title: sections[0]?.title ?? "Captured product intent", source: `${snippetPath.replace(`${root}/`, "")}#document`, acceptanceCriteria: ["Captured product intent is reviewed before planning."], body: [`# ${sections[0]?.title ?? "Captured product intent"}`, "", text.trim(), ""].join("\n") });
  }

  const targetPhase = atomization.questions.length > 0 ? "SPEC_BLOCKED" as const : "SPEC_DRAFTED" as const;
  const transition = await requestPhaseTransition(
    root,
    { command: "hf-spec", targetPhase, operations: ["read", "edit-hyperflow"], artifactsChanged: [{ path: ".hyperflow/specs", action: "created" }] },
    (state) => ({ state })
  );

  return {
    ok: transition.ok,
    command: "hf-spec" as const,
    snippetPath,
    atomization,
    specs: atomization.specs,
    questions: atomization.questions,
    decisions: atomization.decisions,
    blockers: transition.blockers,
    kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
  };
}
