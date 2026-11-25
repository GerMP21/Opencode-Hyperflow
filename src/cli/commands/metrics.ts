import { resolve } from "node:path";

import { hf_collect_metrics, hf_report_metrics, type TelemetryMeasure, type TelemetrySummary } from "../../tools/telemetry.js";

/**
 * `metrics` collects the workflow summary and, optionally, renders the static
 * report. Everything it writes stays in `.hyperflow/telemetry/`.
 */

export interface MetricsCliOptions {
  target: string;
  /** Render the static HTML report in addition to the JSON summary. */
  html?: boolean;
  json?: boolean;
}

const G = "\x1b[32m";
const B = "\x1b[34m";
const Y = "\x1b[33m";
const D = "\x1b[2m";
const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";

function renderMeasures(title: string, measures: readonly TelemetryMeasure[]): string[] {
  const lines = [`${BOLD}${title}${RESET}`];
  for (const measure of measures) {
    if (measure.value === null) {
      lines.push(`  ${Y}${measure.name}${RESET}: ${D}unavailable${measure.reason === null ? "" : ` — ${measure.reason}`}${RESET}`);
    } else {
      lines.push(`  ${measure.name}: ${measure.value} ${D}${measure.unit}${RESET}`);
    }
  }
  return lines;
}

/**
 * The text summary shared by the `metrics` command and `status --metrics`, so
 * the two surfaces cannot drift apart.
 */
export function renderSummaryText(summary: TelemetrySummary): string[] {
  const lines = ["", `${B}[i]${RESET} workflow metrics — local only, nothing left this project`, ""];
  const groups = [
    ["Speed", summary.questions.speed],
    ["Quality", summary.questions.quality],
    ["Token efficiency", summary.questions.tokens],
    ["Adoption", summary.questions.adoption]
  ] as const;
  for (const [title, measures] of groups) {
    lines.push(...renderMeasures(title, measures), "");
  }
  if (summary.excluded.total > 0) {
    const { unattributable, unreadable, unsupported } = summary.excluded.byReason;
    lines.push(
      `${Y}excluded${RESET}: ${String(summary.excluded.total)} observation(s) — ` +
        `unattributable ${String(unattributable)}, unreadable ${String(unreadable)}, unsupported ${String(unsupported)}`,
      ""
    );
  }
  return lines;
}

export async function runMetricsCli(options: MetricsCliOptions): Promise<number> {
  const target = resolve(options.target);
  const collected = await hf_collect_metrics({ targetDir: target });
  const wantsHtml: boolean = options.html === true;
  const wantsJson: boolean = options.json === true;

  if (wantsHtml) {
    const reported = await hf_report_metrics({ targetDir: target, format: "html" });
    if (wantsJson) {
      console.log(JSON.stringify({ summary: collected.summary, report: reported.path }, null, 2));
      return 0;
    }
    console.log(`${G}[ok]${RESET} summary: ${collected.path}`);
    console.log(`${G}[ok]${RESET} report:  ${reported.path}`);
  } else if (wantsJson) {
    console.log(JSON.stringify(collected.summary, null, 2));
    return 0;
  } else {
    console.log(`${G}[ok]${RESET} summary: ${collected.path}`);
  }

  for (const line of renderSummaryText(collected.summary)) console.log(line);
  return 0;
}
