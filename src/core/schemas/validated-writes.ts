import { writeFile } from "node:fs/promises";
import type { ZodType } from "zod";

export async function writeValidatedJson<T>(path: string, schema: ZodType<T>, value: unknown): Promise<T> {
  const parsed = schema.parse(value);
  await writeFile(path, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
  return parsed;
}

export function validateFrontmatterForWrite<T>(schema: ZodType<T>, filename: string, value: unknown): T {
  const parsed = schema.parse(value);
  if (typeof parsed === "object" && parsed !== null && "id" in parsed && typeof parsed.id === "string") {
    const stem = filename.endsWith(".md") ? filename.slice(0, -3) : filename;
    if (stem !== parsed.id) {
      throw new Error(`Filename/id mismatch: ${filename} contains ${parsed.id}`);
    }
  }

  return parsed;
}
