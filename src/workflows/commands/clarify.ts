import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { checkPhaseTransition, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { hf_resolve_question } from "../../tools/hf_resolve_question.js";
import { readQuestions, rootOf } from "./shared.js";

export async function runClarifyCommand(options: { target: string; answers?: Record<string, string>; answerFile?: string; json?: boolean }) {
  const root = rootOf(options.target);
  const answers = options.answers ?? await readAnswers(root, options.answerFile);

  const before = await readQuestions(root);
  const willRemainUnresolved = before.filter((question) => question.frontmatter.status === "unresolved" && answers[question.frontmatter.id] === undefined).map((question) => question.frontmatter.id);
  const targetPhase = willRemainUnresolved.length === 0 ? "SPEC_CONFIRMED" as const : "SPEC_BLOCKED" as const;
  const wanted = { command: "hf-clarify", targetPhase, operations: ["read", "edit-hyperflow"] };

  const preflight = await checkPhaseTransition(root, wanted);
  if (!preflight.ok) {
    return { ok: false, command: "hf-clarify" as const, resolved: [], unresolved: willRemainUnresolved, blockers: preflight.blockers, kernel: { phaseAfter: preflight.phaseAfter, state: null } };
  }

  const resolved = [];
  for (const [questionId, answer] of Object.entries(answers)) resolved.push(await hf_resolve_question({ targetDir: root, questionId, answer }));
  const unresolved = (await readQuestions(root)).filter((question) => question.frontmatter.status === "unresolved").map((question) => question.frontmatter.id);

  const transition = await requestPhaseTransition(root, wanted, (state) => ({
    state: { ...state, approvals: { ...state.approvals, specsApproved: unresolved.length === 0 } }
  }));

  return {
    ok: transition.ok,
    command: "hf-clarify" as const,
    resolved,
    unresolved,
    blockers: transition.blockers,
    kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
  };
}

async function readAnswers(root: string, answerFile: string | undefined): Promise<Record<string, string>> {
  if (answerFile === undefined) return {};
  const parsed = JSON.parse(await readFile(resolve(root, answerFile), "utf8")) as { answers?: Record<string, string> };
  return parsed.answers ?? {};
}
