export const artifactIdPrefixes = {
  spec: "SPEC",
  question: "Q",
  decision: "DEC",
  plan: "PLAN",
  task: "TASK"
} as const;

export type ArtifactIdType = keyof typeof artifactIdPrefixes;

export function formatArtifactId(type: ArtifactIdType, counter: number): string {
  if (!Number.isInteger(counter) || counter < 1) {
    throw new Error(`Invalid ${type} counter: ${counter}`);
  }

  return `${artifactIdPrefixes[type]}-${counter.toString().padStart(4, "0")}`;
}

export function parseArtifactCounter(type: ArtifactIdType, id: string): number | null {
  const prefix = artifactIdPrefixes[type];
  const match = new RegExp(`^${prefix}-(\\d{4})$`).exec(id);

  if (match?.[1] === undefined) {
    return null;
  }

  return Number.parseInt(match[1], 10);
}

export function allocateDeterministicId(type: ArtifactIdType, existingIds: readonly string[], storedCounter = 0): string {
  const highestExistingCounter = existingIds.reduce((highest, id) => {
    const counter = parseArtifactCounter(type, id);
    return counter === null ? highest : Math.max(highest, counter);
  }, 0);

  return formatArtifactId(type, Math.max(storedCounter, highestExistingCounter) + 1);
}

export function validateFilenameId(filename: string, id: string): boolean {
  const normalized = filename.replaceAll("\\", "/");
  const basename = normalized.slice(normalized.lastIndexOf("/") + 1);
  const stem = basename.endsWith(".md") ? basename.slice(0, -3) : basename;

  return stem === id;
}
