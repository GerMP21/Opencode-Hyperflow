import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import { TELEMETRY_EVENT_VERSION, WorkflowPhaseSchema, type QualityReport, type State } from "../core/schemas/index.js";

/**
 * Workflow telemetry.
 *
 * Local only: the event stream, the summary and the report all live inside the
 * project, and nothing leaves it. A metric that cannot be measured is
 * reported as unavailable — never estimated, and never quietly omitted.
 */

export const TELEMETRY_VERSION = TELEMETRY_EVENT_VERSION;

export interface TelemetryEvent {
  readonly id: string;
  readonly version: number;
  readonly event: string;
  readonly phase: string;
  readonly occurredAt: string;
  readonly actor: string;
  readonly details: Record<string, unknown>;
}

/**
 * Observations that were read but could not be aggregated. Each one is counted
 * by reason, so an exclusion is visible instead of silently dropping data.
 */
export interface ExcludedObservations {
  readonly total: number;
  readonly byReason: {
    readonly unattributable: number;
    readonly unreadable: number;
    readonly unsupported: number;
  };
}

export interface TelemetrySummary {
  readonly version: number;
  readonly generatedAt: string;
  readonly phase: string;
  readonly counters: {
    readonly specsCreated: number;
    readonly questionsResolved: number;
    readonly decisionsRecorded: number;
    readonly planVersions: number;
    readonly tasksCompleted: number;
    readonly repairLoops: number;
    readonly fuzzRuns: number;
    readonly ablationRuns: number;
    readonly events: number;
    readonly approvalsRecorded: number;
  };
  readonly gates: {
    readonly total: number;
    readonly passed: number;
    readonly failed: number;
    readonly setupRequired: number;
  };
  readonly quality: {
    readonly overall: string | null;
    readonly coverage: number | null;
    readonly ablationSensitivity: string | null;
    readonly fuzzStatus: string | null;
  };
  readonly durations: {
    readonly firstEventAt: string | null;
    readonly lastEventAt: string | null;
    readonly spanMs: number | null;
  };
  /** The PRD's four measurement questions, each answered or declared unavailable. */
  readonly questions: {
    readonly speed: readonly TelemetryMeasure[];
    readonly quality: readonly TelemetryMeasure[];
    readonly tokens: readonly TelemetryMeasure[];
    readonly adoption: readonly TelemetryMeasure[];
  };
  readonly unavailable: readonly string[];
  /** Observations excluded from aggregation, with the reason each was excluded. */
  readonly excluded: ExcludedObservations;
}

/** One named measurement. `value: null` means it could not be measured. */
export interface TelemetryMeasure {
  readonly name: string;
  readonly value: number | string | null;
  readonly unit: string;
  readonly reason: string | null;
}

export interface CollectMetricsOptions {
  targetDir: string;
}

export interface CollectMetricsResult {
  ok: boolean;
  path: string;
  summary: TelemetrySummary;
}

export interface ReportMetricsOptions {
  targetDir: string;
  format?: "json" | "html";
}

export interface ReportMetricsResult {
  ok: boolean;
  path: string;
  format: "json" | "html";
  summary: TelemetrySummary;
}

/** The audit trail, plus a count of what could not be aggregated. */
export interface AuditStore {
  readonly events: TelemetryEvent[];
  readonly excluded: ExcludedObservations;
}

/**
 * Reads the audit trail. A missing trail is an empty trail, not an error.
 *
 * A record is excluded, not silently dropped, when it cannot be parsed, was
 * written under a newer event version, or cannot be attributed to a phase and
 * a time.
 */
export async function readAuditStore(root: string): Promise<AuditStore> {
  const excluded = { unattributable: 0, unreadable: 0, unsupported: 0 };
  let raw: string;
  try {
    raw = await readFile(join(root, ".hyperflow", "audit.log"), "utf8");
  } catch {
    return { events: [], excluded: { total: 0, byReason: excluded } };
  }

  const events: TelemetryEvent[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;

    let parsed: Partial<TelemetryEvent> & { details?: unknown; version?: unknown };
    try {
      parsed = JSON.parse(trimmed) as Partial<TelemetryEvent> & { details?: unknown; version?: unknown };
    } catch {
      excluded.unreadable += 1;
      continue;
    }
    if (typeof parsed.event !== "string") {
      excluded.unreadable += 1;
      continue;
    }

    const version = typeof parsed.version === "number" ? parsed.version : TELEMETRY_EVENT_VERSION;
    if (version > TELEMETRY_EVENT_VERSION) {
      excluded.unsupported += 1;
      continue;
    }

    const phase = WorkflowPhaseSchema.safeParse(parsed.phase);
    if (!phase.success || typeof parsed.occurredAt !== "string" || parsed.occurredAt === "") {
      excluded.unattributable += 1;
      continue;
    }

    events.push({
      id: parsed.id ?? "",
      version,
      event: parsed.event,
      phase: phase.data,
      occurredAt: parsed.occurredAt,
      actor: parsed.actor ?? "system",
      details: (parsed.details ?? {}) as Record<string, unknown>,
    });
  }

  const total = excluded.unattributable + excluded.unreadable + excluded.unsupported;
  return { events, excluded: { total, byReason: excluded } };
}

export async function readAuditEvents(root: string): Promise<TelemetryEvent[]> {
  return (await readAuditStore(root)).events;
}

async function countArtifacts(root: string, directory: string): Promise<number> {
  try {
    const entries = await readdir(join(root, ".hyperflow", directory));
    return entries.filter((entry) => entry.endsWith(".md")).length;
  } catch {
    return 0;
  }
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return null;
  }
}

function countByStatus(statuses: readonly string[]): { total: number; passed: number; failed: number; setupRequired: number } {
  return {
    total: statuses.length,
    passed: statuses.filter((status) => status === "passed").length,
    failed: statuses.filter((status) => status === "failed").length,
    setupRequired: statuses.filter((status) => status === "setup-required").length,
  };
}

function measure(name: string, value: number | string | null, unit: string, reason: string | null = null): TelemetryMeasure {
  return { name, value, unit, reason };
}

interface QuestionInputs {
  readonly events: readonly TelemetryEvent[];
  readonly gates: readonly { readonly id: string; readonly status: string }[];
  readonly approvals: readonly { readonly kind: string; readonly status: string }[];
  readonly state: State | null;
  readonly report: QualityReport | null;
}

/**
 * Answers the PRD's four measurement questions from the recorded evidence.
 *
 * A measure the evidence cannot support is returned with `value: null` and a
 * reason. Nothing is estimated, and an empty history reports absence rather
 * than zero.
 */
function buildQuestions(inputs: QuestionInputs): TelemetrySummary["questions"] {
  const { events, gates, approvals, state, report } = inputs;
  const spanMs =
    events.length > 1 ? new Date(events.at(-1)?.occurredAt ?? "").getTime() - new Date(events[0]?.occurredAt ?? "").getTime() : null;
  const completedTasks = state?.metrics.tasksCompleted ?? 0;

  // Speed — time between phases and time per task.
  const phaseGaps: number[] = [];
  for (let index = 1; index < events.length; index += 1) {
    const previous = events[index - 1];
    const current = events[index];
    if (previous === undefined || current === undefined) continue;
    if (previous.phase === current.phase) continue;
    const gap = new Date(current.occurredAt).getTime() - new Date(previous.occurredAt).getTime();
    if (Number.isFinite(gap) && gap >= 0) phaseGaps.push(gap);
  }
  const speed: TelemetryMeasure[] = [
    measure(
      "time between phases",
      phaseGaps.length === 0 ? null : Math.round(phaseGaps.reduce((total, gap) => total + gap, 0) / phaseGaps.length),
      "ms per phase transition",
      phaseGaps.length === 0 ? "no phase transitions have been recorded" : null,
    ),
    measure(
      "time per completed task",
      spanMs === null || completedTasks === 0 ? null : Math.round(spanMs / completedTasks),
      "ms per task",
      spanMs === null ? "no workflow events have been recorded" : completedTasks === 0 ? "no task has completed" : null,
    ),
  ];

  // Quality — pass rate, drift findings, coverage.
  const testGates = gates.filter((gate) => gate.id === "unitTestsPass" || gate.id === "typecheckPasses" || gate.id === "lintPasses");
  const passedTestGates = testGates.filter((gate) => gate.status === "passed").length;
  const driftFindings = gates.filter(
    (gate) => (gate.id === "specDrift" || gate.id === "behaviorDriftForRefactor") && gate.status === "failed",
  ).length;
  const coverageGate = gates.find((gate) => gate.id === "coverageMinimum") as { id: string; status: string; value?: number | null } | undefined;
  const quality: TelemetryMeasure[] = [
    measure(
      "gate pass rate",
      gates.length === 0 ? null : Math.round((passedTestGates / Math.max(testGates.length, 1)) * 100),
      "% of required test gates passing",
      gates.length === 0 ? "no verification run has been recorded" : null,
    ),
    measure("drift findings", report === null ? null : driftFindings, "failing drift gates", report === null ? "no quality report has been recorded" : null),
    measure("coverage", coverageGate?.value ?? null, "% of lines", coverageGate === undefined ? "coverage has not been measured" : null),
  ];

  // Token efficiency — the host does not report token usage to plugins.
  const tokens: TelemetryMeasure[] = [
    measure("approximate tokens per phase", null, "tokens", "the host does not report token usage to plugins"),
    measure("tests generated", null, "tests", "the workflow records test outcomes, not test authoring"),
  ];

  // Adoption — commands used, drop-off phase, override frequency.
  const commandNames = new Set<string>();
  for (const event of events) {
    const declared = event.details["command"];
    if (typeof declared === "string" && declared.length > 0) {
      commandNames.add(declared);
      continue;
    }
    if (event.event.startsWith("command.")) commandNames.add(event.event.slice("command.".length));
  }
  const resolved = approvals.filter((record) => record.status === "approved" || record.status === "rejected");
  const rejected = approvals.filter((record) => record.status === "rejected").length;
  const adoption: TelemetryMeasure[] = [
    measure(
      "commands used",
      commandNames.size === 0 ? null : commandNames.size,
      "distinct commands",
      commandNames.size === 0 ? "no command usage has been recorded" : null,
    ),
    measure("drop-off phase", state?.phase ?? null, "phase", state === null ? "the project is not initialized" : null),
    measure(
      "override frequency",
      resolved.length === 0 ? null : Math.round((rejected / resolved.length) * 100),
      "% of resolved approvals rejected",
      resolved.length === 0 ? "no approval has been resolved" : null,
    ),
  ];

  return { speed, quality, tokens, adoption };
}

export async function hf_collect_metrics(options: CollectMetricsOptions): Promise<CollectMetricsResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const state: State | null = await repository.readState();
  const store = await readAuditStore(root);
  const events = store.events;
  const report = await readJson<QualityReport>(join(root, ".hyperflow", "quality-report.json"));
  const fuzz = await readJson<{ status?: string }>(join(root, ".hyperflow", "fuzz", "latest.json"));
  const ablation = await readJson<{ status?: string }>(join(root, ".hyperflow", "ablation", "latest.json"));

  const gates = report?.gates ?? [];
  const gateStatuses = gates.map((gate) => gate.status);
  const metrics = state?.metrics;
  const approvals = state?.approvals.records ?? [];
  const coverageGate = gates.find((gate) => gate.id === "coverageMinimum") as { value?: number | null } | undefined;

  const firstEventAt = events[0]?.occurredAt ?? null;
  const lastEventAt = events.at(-1)?.occurredAt ?? null;

  const questions = buildQuestions({ events, gates, approvals, state, report });

  const unavailable: string[] = [];
  for (const measure of [...questions.speed, ...questions.quality, ...questions.tokens, ...questions.adoption]) {
    if (measure.value === null && measure.reason !== null) unavailable.push(`${measure.name} (${measure.reason})`);
  }

  const summary: TelemetrySummary = {
    version: TELEMETRY_VERSION,
    generatedAt: new Date().toISOString(),
    phase: state?.phase ?? "EMPTY",
    counters: {
      specsCreated: await countArtifacts(root, "specs"),
      questionsResolved: await countArtifacts(root, "decisions"),
      decisionsRecorded: await countArtifacts(root, "decisions"),
      planVersions: metrics?.planVersions ?? 0,
      tasksCompleted: metrics?.tasksCompleted ?? 0,
      repairLoops: metrics?.repairLoops ?? 0,
      fuzzRuns: metrics?.fuzzRuns ?? 0,
      ablationRuns: metrics?.ablationRuns ?? 0,
      events: events.length,
      approvalsRecorded: approvals.length,
    },
    gates: countByStatus(gateStatuses),
    quality: {
      overall: report?.overall ?? null,
      coverage: coverageGate?.value ?? null,
      ablationSensitivity: ablation?.status ?? null,
      fuzzStatus: fuzz?.status ?? null,
    },
    durations: {
      firstEventAt,
      lastEventAt,
      spanMs:
        firstEventAt !== null && lastEventAt !== null ? new Date(lastEventAt).getTime() - new Date(firstEventAt).getTime() : null,
    },
    questions,
    unavailable,
    excluded: store.excluded,
  };

  const directory = join(root, ".hyperflow", "telemetry");
  await mkdir(directory, { recursive: true });
  const path = join(directory, "summary.json");
  await atomicWriteJson(path, summary);

  return { ok: true, path, summary };
}

export async function hf_report_metrics(options: ReportMetricsOptions): Promise<ReportMetricsResult> {
  const root = resolve(options.targetDir);
  const collected = await hf_collect_metrics({ targetDir: root });
  const format = options.format ?? "json";
  const directory = join(root, ".hyperflow", "telemetry");
  await mkdir(directory, { recursive: true });

  if (format === "json") {
    return { ok: true, path: collected.path, format, summary: collected.summary };
  }

  const path = join(directory, "report.html");
  await writeFile(path, renderHtmlReport(collected.summary), "utf8");
  return { ok: true, path, format, summary: collected.summary };
}

/** Renders a self-contained report: no server, no network, no external assets. */
export function renderHtmlReport(summary: TelemetrySummary): string {
  const rows: Array<[string, string]> = [
    ["Phase", summary.phase],
    ["Specifications", String(summary.counters.specsCreated)],
    ["Decisions recorded", String(summary.counters.decisionsRecorded)],
    ["Plan versions", String(summary.counters.planVersions)],
    ["Tasks completed", String(summary.counters.tasksCompleted)],
    ["Repair loops", String(summary.counters.repairLoops)],
    ["Fuzz runs", String(summary.counters.fuzzRuns)],
    ["Ablation runs", String(summary.counters.ablationRuns)],
    ["Workflow events", String(summary.counters.events)],
    ["Approvals recorded", String(summary.counters.approvalsRecorded)],
    ["Gates passed", String(summary.gates.passed)],
    ["Gates failed", String(summary.gates.failed)],
    ["Gates setup-required", String(summary.gates.setupRequired)],
    ["Ablation sensitivity", summary.quality.ablationSensitivity ?? "unavailable"],
    ["Fuzz status", summary.quality.fuzzStatus ?? "unavailable"],
    ["Workflow span", summary.durations.spanMs === null ? "unavailable" : `${String(summary.durations.spanMs)} ms`],
  ];

  const body = rows.map(([label, value]) => `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join("\n");
  const questionSections = (
    [
      ["Speed", summary.questions.speed],
      ["Quality", summary.questions.quality],
      ["Token efficiency", summary.questions.tokens],
      ["Adoption", summary.questions.adoption],
    ] as const
  )
    .map(([title, measures]) => {
      const items = measures
        .map((item) => {
          const shown = item.value === null ? "unavailable" : `${String(item.value)} ${item.unit}`;
          const note = item.value === null && item.reason !== null ? ` <em>(${escapeHtml(item.reason)})</em>` : "";
          return `<li><strong>${escapeHtml(item.name)}:</strong> ${escapeHtml(shown)}${note}</li>`;
        })
        .join("");
      return `<h2>${escapeHtml(title)}</h2><ul>${items}</ul>`;
    })
    .join("\n");
  const unavailable =
    summary.unavailable.length === 0
      ? ""
      : `<h2>Not measured</h2><ul>${summary.unavailable.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
  const { total, byReason } = summary.excluded;
  const exclusions = total === 0
    ? "<h2>Exclusions</h2><p>No observations were excluded.</p>"
    : `<h2>Exclusions</h2><p>${String(total)} observation(s) excluded: unattributable ${String(byReason.unattributable)}, unreadable ${String(byReason.unreadable)}, unsupported ${String(byReason.unsupported)}.</p>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HyperFlow workflow metrics</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 15px/1.5 ui-sans-serif, system-ui, sans-serif; margin: 0 auto; max-width: 42rem; padding: 2rem 1rem; }
  h1 { font-size: 1.4rem; margin-bottom: .25rem; }
  p.sub { margin-top: 0; opacity: .7; }
  table { border-collapse: collapse; width: 100%; margin: 1.5rem 0; }
  th, td { text-align: left; padding: .45rem .6rem; border-bottom: 1px solid rgba(128,128,128,.35); }
  th { font-weight: 600; }
  ul { padding-left: 1.1rem; }
  footer { margin-top: 2rem; font-size: .85rem; opacity: .7; }
</style>
</head>
<body>
<h1>HyperFlow workflow metrics</h1>
<p class="sub">Generated ${escapeHtml(summary.generatedAt)} — local only, nothing left this project.</p>
${questionSections}
<table>
${body}
</table>
${unavailable}
${exclusions}
<footer>Produced by the HyperFlow plugin. Metrics that cannot be measured are listed as unavailable rather than estimated.</footer>
</body>
</html>
`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
