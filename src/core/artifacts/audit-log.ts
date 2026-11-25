import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

import { AuditEventSchema, TELEMETRY_EVENT_VERSION, type AuditEvent } from "../schemas/index.js";

/**
 * Appends one audit event.
 *
 * The record always carries the event version. Callers do not pass it, so a new
 * writer cannot silently omit it; a caller that already set one keeps it.
 */
export async function appendAuditEvent(path: string, event: unknown): Promise<AuditEvent> {
  const base = typeof event === "object" && event !== null ? (event as Record<string, unknown>) : {};
  const parsed = AuditEventSchema.parse({ version: TELEMETRY_EVENT_VERSION, ...base });
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(parsed)}\n`, "utf8");
  return parsed;
}
