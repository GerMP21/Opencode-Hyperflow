import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { toPosixPath } from "../../core/paths.js";

import { ArtifactRepository, atomicWriteFile } from "../../core/artifacts/index.js";
import { QualityGatesSchema, type QualityGate } from "../../core/schemas/index.js";
import { checkPhaseTransition, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { detectCiProvider, writeCiConfiguration } from "../../tools/ci.js";
import { rootOf } from "./shared.js";

export interface ShipCommandOptions {
  target: string;
  confirmDirty?: boolean;
  json?: boolean;
}

interface BlockingGate {
  id: string;
  name: string;
  details: string | null;
}

/**
 * `/hf-ship` — produces the release artifact set and moves the project to
 * SHIP_READY through the kernel. It refuses while a required quality gate is
 * failing, never deploys, and emits publish/tag/deploy only as instructions
 * that require explicit approval.
 */
export async function runShipCommand(options: ShipCommandOptions) {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const wanted = { command: "hf-ship", targetPhase: "SHIP_READY" as const, operations: ["read", "edit-hyperflow"] };

  const preflight = await checkPhaseTransition(root, wanted);
  if (!preflight.ok) {
    return {
      ok: false,
      command: "hf-ship" as const,
      phase: preflight.phaseBefore,
      blockingGates: [] as BlockingGate[],
      blockers: preflight.blockers,
      artifacts: [] as string[],
      warnings: [] as string[],
      deployInstructions: [] as string[],
      kernel: { phaseAfter: preflight.phaseAfter, state: null }
    };
  }

  const gates = await readGates(root);
  const blockingGates = gates.filter((gate) => gate.required && gate.status === "failed").map((gate) => ({ id: gate.id, name: gate.name, details: gate.details }));
  if (blockingGates.length > 0) {
    return {
      ok: false,
      command: "hf-ship" as const,
      phase: preflight.phaseBefore,
      blockingGates,
      blockers: blockingGates.map((gate) => ({ code: "GATE_FAILED", message: `${gate.id} (${gate.name}) is failing: ${gate.details ?? "no details"}` })),
      artifacts: [] as string[],
      warnings: [] as string[],
      deployInstructions: [] as string[],
      kernel: { phaseAfter: preflight.phaseAfter, state: state }
    };
  }

  const dirty = await dirtyPaths(root);
  if (dirty.length > 0 && options.confirmDirty !== true) {
    return {
      ok: false,
      command: "hf-ship" as const,
      phase: preflight.phaseBefore,
      blockingGates: [] as BlockingGate[],
      blockers: [{ code: "DIRTY_WORKING_TREE", message: `Uncommitted changes: ${dirty.join(", ")}. Commit or stash them, or confirm the override explicitly.` }],
      dirtyPaths: dirty,
      artifacts: [] as string[],
      warnings: [] as string[],
      deployInstructions: [] as string[],
      kernel: { phaseAfter: preflight.phaseAfter, state: state }
    };
  }

  const warnings = gates.filter((gate) => !gate.required && gate.status !== "passed").map((gate) => `${gate.id}: ${gate.status}`);
  const artifacts = await writeReleaseArtifacts(root, repository);
  const deployInstructions = [
    "Publish the package only after explicit approval (kind: publish).",
    "Tag the release only after explicit approval (kind: tag).",
    "Deploy only after explicit approval (kind: deploy)."
  ];

  const transition = await requestPhaseTransition(
    root,
    { ...wanted, artifactsChanged: artifacts.map((path) => ({ path, action: "created" })) },
    (current) => ({ state: current })
  );

  return {
    ok: transition.ok,
    command: "hf-ship" as const,
    phase: transition.phaseAfter,
    blockingGates: [] as BlockingGate[],
    blockers: transition.blockers,
    dirtyOverride: dirty.length > 0 && options.confirmDirty === true,
    dirtyPaths: dirty,
    artifacts,
    warnings,
    deployInstructions,
    kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
  };
}

async function readGates(root: string): Promise<QualityGate[]> {
  const reportRaw = await readFile(join(root, ".hyperflow", "quality-report.json"), "utf8").catch(() => null);
  if (reportRaw !== null) {
    try {
      const parsed = JSON.parse(reportRaw) as { gates?: unknown };
      if (Array.isArray(parsed.gates)) return parsed.gates as QualityGate[];
    } catch {
      // fall through to quality-gates.json
    }
  }
  const raw = await readFile(join(root, ".hyperflow", "quality-gates.json"), "utf8").catch(() => null);
  if (raw === null) return [];
  try {
    return QualityGatesSchema.parse(JSON.parse(raw)).gates;
  } catch {
    return [];
  }
}

async function writeReleaseArtifacts(root: string, repository: ArtifactRepository): Promise<string[]> {
  const state = await repository.readState();
  const tasks = await repository.readTasks();
  const version = await packageVersion(root);
  const previousVersion = await previousReleaseVersion(root);
  const completed = tasks?.tasks.filter((task) => task.status === "passed" || task.status === "completed") ?? [];
  const provider = await detectCiProvider(root);

  const releaseDir = join(root, ".hyperflow");
  const releasePath = join(releaseDir, "release.md");
  const rollbackPath = join(releaseDir, "rollback.md");
  const migrationPath = join(releaseDir, "migration-checklist.md");
  const observabilityPath = join(releaseDir, "observability-checklist.md");
  const ciPath = provider === null ? null : join(releaseDir, "ci", `${provider}.yml`);

  const lines = [
    `# Release ${version}`,
    "",
    previousVersion === null ? "This is the first recorded release." : `Previous release: ${previousVersion}`,
    "",
    "## Changes",
    "",
    ...(completed.length === 0 ? ["- No completed tasks are recorded for this release."] : completed.map((task) => `- ${task.id}: ${task.title}`)),
    "",
    "## Quality gates",
    "",
    ...(state === null ? ["- No gate state recorded."] : Object.entries(state.gates).map(([id, status]) => `- ${id}: ${status}`)),
    "",
    "## Artifacts",
    "",
    `- Release notes: .hyperflow/release.md`,
    `- Rollback plan: .hyperflow/rollback.md`,
    `- Migration checklist: .hyperflow/migration-checklist.md`,
    `- Observability checklist: .hyperflow/observability-checklist.md`,
    `- CI configuration: ${ciPath === null ? "no CI provider detected" : relativeTo(root, ciPath)}`,
    "",
    "## Publish, tag, and deploy (approval required)",
    "",
    "- Publishing, tagging, and deployment are never performed by hf-ship or by any HyperFlow tool; each is a step you run yourself.",
    "- [ ] Tag the release — approval required: commit (it changes the repository history). Request it with hf_request_approval.",
    "- [ ] Publish the package — approval required: deploy (a publication ships the release to users).",
    "- [ ] Deploy — approval required: deploy. HyperFlow denies deployment in every phase, so this step is always run outside HyperFlow after the grant is recorded.",
    ""
  ];
  await atomicWriteFile(releasePath, `${lines.join("\n")}\n`);

  await atomicWriteFile(
    rollbackPath,
    [
      `# Rollback plan — ${version}`,
      "",
      "1. Revert the release commit or restore the previous artifact backup.",
      "2. Re-run the project's test and quality gates.",
      "3. Roll back migrations in reverse order after explicit approval.",
      "4. Notify the affected users with the incident summary.",
      ""
    ].join("\n")
  );
  await atomicWriteFile(
    migrationPath,
    ["# Migration checklist", "", "- [ ] Back up the database or project state.", "- [ ] Apply migrations in order.", "- [ ] Verify the new schema.", "- [ ] Record the migration result in the audit log.", ""].join("\n")
  );
  await atomicWriteFile(
    observabilityPath,
    ["# Observability checklist", "", "- [ ] Health endpoint responds.", "- [ ] Error rate and latency dashboards are wired.", "- [ ] Alerts are configured for the release.", "- [ ] Logs include the release identifier.", ""].join("\n")
  );

  const artifacts = [relativeTo(root, releasePath), relativeTo(root, rollbackPath), relativeTo(root, migrationPath), relativeTo(root, observabilityPath)];
  if (provider !== null) {
    // One derivation for /hf-ship and hf_generate_ci: steps come from the test map and the configured gates.
    const { path } = await writeCiConfiguration(root, provider);
    artifacts.push(relativeTo(root, path));
  }
  return artifacts;
}

async function dirtyPaths(root: string): Promise<string[]> {
  return new Promise((resolvePaths) => {
    const child = spawn("git", ["status", "--porcelain"], { cwd: root, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let stdout = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.on("error", () => resolvePaths([]));
    child.on("close", () => resolvePaths(stdout.split(/\r?\n/).map((line) => line.slice(3).trim()).filter((path) => path !== "")));
  });
}

async function packageVersion(root: string): Promise<string> {
  const raw = await readFile(join(root, "package.json"), "utf8").catch(() => null);
  if (raw === null) return "unversioned";
  try {
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === "string" && parsed.version.trim() !== "" ? parsed.version : "unversioned";
  } catch {
    return "unversioned";
  }
}

async function previousReleaseVersion(root: string): Promise<string | null> {
  const raw = await readFile(join(root, ".hyperflow", "release-history.json"), "utf8").catch(() => null);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as { versions?: unknown };
    if (!Array.isArray(parsed.versions)) return null;
    const last = parsed.versions.at(-1);
    return typeof last === "string" ? last : null;
  } catch {
    return null;
  }
}

function relativeTo(root: string, path: string): string {
  return path.startsWith(root) ? toPosixPath(path.slice(root.length + 1)) : path;
}
