import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

import { AuditEventSchema, type AuditEvent } from "../schemas/index.js";

export async function appendAuditEvent(path: string, event: unknown): Promise<AuditEvent> {
  const parsed = AuditEventSchema.parse(event);
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(parsed)}\n`, "utf8");
  return parsed;
}
