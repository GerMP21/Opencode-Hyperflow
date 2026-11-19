import { z } from "zod";
import {
  CURRENT_SCHEMA_VERSION,
  MigrationRecordSchema,
  StateSchema,
  createInitialState,
  type Diagnostic,
  type MigrationRecord,
  type State
} from "./index.js";

type MigrationHandler = (input: unknown) => unknown;

const legacyProjectKeys = ["testRunners", "linters", "typecheck"] as const;

interface MigrationEntry {
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly name: string;
  readonly migrate: MigrationHandler;
}

export interface MigrationResult {
  readonly state: State;
  readonly migrations: readonly MigrationRecord[];
  readonly diagnostics: readonly Diagnostic[];
  readonly recovered: boolean;
}

const migrationRegistry = new Map<number, MigrationEntry>([
  [
    1,
    {
      fromVersion: 1,
      toVersion: CURRENT_SCHEMA_VERSION,
      name: "v1 identity migration",
      migrate: (input) => input
    }
  ]
]);

function nowIso(): string {
  return new Date().toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripLegacyProjectKeys(input: unknown): unknown {
  if (!isRecord(input) || !isRecord(input.project)) {
    return input;
  }

  const project = { ...input.project };
  let removed = false;

  for (const key of legacyProjectKeys) {
    if (key in project) {
      delete project[key];
      removed = true;
    }
  }

  if (!removed) {
    return input;
  }

  return { ...input, project };
}

function diagnostic(code: string, message: string, path: string): Diagnostic {
  return {
    id: `DIAG-${code}`,
    severity: "error",
    code,
    message,
    path,
    artifactId: null,
    createdAt: nowIso()
  };
}

function migrationRecord(entry: MigrationEntry, status: MigrationRecord["status"]): MigrationRecord {
  return MigrationRecordSchema.parse({
    id: `MIG-${String(entry.fromVersion).padStart(4, "0")}`,
    fromVersion: entry.fromVersion,
    toVersion: entry.toVersion,
    name: entry.name,
    appliedAt: nowIso(),
    status,
    diagnostics: []
  });
}

export function registeredMigrations(): readonly MigrationEntry[] {
  return [...migrationRegistry.values()];
}

export function migrateState(input: unknown, options: { recoverInvalid?: boolean; projectName?: string } = {}): MigrationResult {
  const version = z.object({ version: z.number().int().min(1) }).passthrough().safeParse(input);

  if (!version.success) {
    if (options.recoverInvalid === true) {
      return recoverState("INVALID_STATE_VERSION", "State is missing a valid numeric version", options.projectName);
    }

    throw new Error("State is missing a valid numeric version");
  }

  const entry = migrationRegistry.get(version.data.version);
  if (entry === undefined) {
    if (options.recoverInvalid === true) {
      return recoverState("UNSUPPORTED_STATE_VERSION", `Unsupported state version: ${version.data.version}`, options.projectName);
    }

    throw new Error(`Unsupported state version: ${version.data.version}`);
  }

  const migrated = entry.migrate(input);
  const state = StateSchema.safeParse(stripLegacyProjectKeys(migrated));
  if (!state.success) {
    if (options.recoverInvalid === true) {
      return recoverState("INVALID_STATE", z.prettifyError(state.error), options.projectName);
    }

    throw state.error;
  }

  return {
    state: state.data,
    migrations: [migrationRecord(entry, "applied")],
    diagnostics: [],
    recovered: false
  };
}

function recoverState(code: string, message: string, projectName = "recovered-project"): MigrationResult {
  const state = createInitialState(projectName);
  state.phase = "BLOCKED";

  return {
    state,
    migrations: [
      MigrationRecordSchema.parse({
        id: "MIG-0001",
        fromVersion: 1,
        toVersion: CURRENT_SCHEMA_VERSION,
        name: "invalid-state recovery",
        appliedAt: nowIso(),
        status: "recovered",
        diagnostics: [code]
      })
    ],
    diagnostics: [diagnostic(code, message, ".hyperflow/state.json")],
    recovered: true
  };
}
