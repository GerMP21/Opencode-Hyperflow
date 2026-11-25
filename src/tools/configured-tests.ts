import { resolve } from "node:path";

import { ArtifactRepository } from "../core/artifacts/index.js";
import type { TestRunResult } from "./test-run-types.js";
import { hf_generate_test_command, hf_run_tests } from "./testing.js";

/** The test-map slots a command-running tool may name. */
export const CONFIGURED_TEST_KINDS = ["unit", "integration", "bdd", "property", "fuzz", "coverage", "lint", "typecheck", "browser"] as const;
export type ConfiguredTestKind = (typeof CONFIGURED_TEST_KINDS)[number];

export interface ConfiguredTestRunOptions {
  targetDir: string;
  kind: ConfiguredTestKind;
  /** Narrow a unit or integration run to the task's expected test files. */
  taskId?: string | null;
  timeoutMs?: number;
  logName?: string;
}

export interface ConfiguredTestRunResult {
  ok: boolean;
  kind: ConfiguredTestKind;
  command: string | null;
  result: TestRunResult | null;
  message: string;
  available: ConfiguredTestKind[];
}

/**
 * Runs a test kind the project configured, never an arbitrary command.
 *
 * This is the model-facing command runner: the tool registry points at it, so
 * the only command a model can execute through `hf_run_tests` is one the
 * project's test map already names. Internal callers keep the lower-level
 * `hf_run_tests`, which accepts the command the lifecycle generated.
 */
export async function hf_run_configured_tests(options: ConfiguredTestRunOptions): Promise<ConfiguredTestRunResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const testMap = await repository.readTestMap();
  if (testMap === null) {
    return { ok: false, kind: options.kind, command: null, result: null, message: "No test-map.json found. Run /hf-testmap first.", available: [] };
  }

  const available = CONFIGURED_TEST_KINDS.filter((kind) => {
    const value = testMap[kind] ?? null;
    return typeof value === "string" && value.trim() !== "";
  });
  if (!CONFIGURED_TEST_KINDS.includes(options.kind)) {
    return { ok: false, kind: options.kind, command: null, result: null, message: `Unknown test kind "${options.kind}".`, available };
  }

  const configured = testMap[options.kind];
  if (typeof configured !== "string" || configured.trim() === "") {
    return {
      ok: false,
      kind: options.kind,
      command: null,
      result: null,
      message: `No ${options.kind} command is configured in .hyperflow/test-map.json. Available kinds: ${available.join(", ") || "none"}.`,
      available
    };
  }

  let command = configured;
  if (options.taskId !== undefined && options.taskId !== null && (options.kind === "unit" || options.kind === "integration")) {
    const targeted = await hf_generate_test_command({ targetDir: root, taskId: options.taskId });
    if (targeted.ok && targeted.command !== null) command = targeted.command;
  }

  const result = await hf_run_tests({
    targetDir: root,
    command,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.logName === undefined ? {} : { logName: options.logName })
  });
  return { ok: result.ok, kind: options.kind, command, result, message: result.refused === true ? (result.reason ?? `The ${options.kind} command is a deployment and was refused.`) : `${options.kind} command ${result.ok ? "passed" : "failed"}: ${command}`, available };
}
