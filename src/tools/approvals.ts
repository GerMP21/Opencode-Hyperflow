import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import { matchesPathGlob } from "../core/permissions.js";
import {
  ApprovalKindSchema,
  type ApprovalKind,
  type ApprovalRecord,
  type State
} from "../core/schemas/index.js";

/**
 * Durable approval request, resolution and lookup.
 *
 * The approval record itself lives in `state.approvals.records`, so a fresh
 * `ArtifactRepository` reads it back after a restart. The record schema is
 * fixed by the state contract and carries `relatedArtifacts` (artifact ids),
 * not arbitrary paths. The scoped resources a grant covers therefore live in
 * `.hyperflow/approval-scopes.json`, keyed by approval id. A grant is only
 * effective when both halves agree: the state record says `approved`, and the
 * scope file says which paths that approval covers.
 *
 * The ten kinds come from `ApprovalKindSchema`. Every entry point rejects a
 * kind outside that set and writes nothing.
 */

export const approvalKinds = ApprovalKindSchema.options;
export const APPROVAL_KINDS = approvalKinds;

const approvalScopeSchema = z.object({
  version: z.literal(1),
  scopes: z.array(
    z.object({
      id: z.string().min(1),
      kind: ApprovalKindSchema,
      resources: z.array(z.string().min(1))
    }).strict()
  )
}).strict();

type ApprovalScopeFile = z.infer<typeof approvalScopeSchema>;

export interface ApprovalRequestInput {
  readonly targetDir: string;
  readonly kind: string;
  readonly resources?: readonly string[];
  readonly reason?: string | null;
}

export interface ApprovalResolveInput {
  readonly targetDir: string;
  readonly approvalId: string;
  readonly decision: string;
  readonly reason?: string | null;
}

export interface ApprovalLookupInput {
  readonly targetDir: string;
  readonly kind: string;
  readonly resource?: string | null;
}

export interface ApprovalResult {
  readonly ok: boolean;
  readonly kind: ApprovalKind | null;
  readonly approval: ApprovalRecord | null;
  readonly resources: readonly string[];
  readonly acceptedKinds: readonly ApprovalKind[];
  readonly message: string;
}

export interface ApprovalLookupResult {
  readonly ok: boolean;
  readonly allowed: boolean;
  readonly kind: ApprovalKind | null;
  readonly resource: string | null;
  readonly approvalId: string | null;
  readonly message: string;
}

function scopePath(targetDir: string): string {
  return join(targetDir, ".hyperflow", "approval-scopes.json");
}

async function readScopes(targetDir: string): Promise<ApprovalScopeFile> {
  try {
    const raw = await readFile(scopePath(targetDir), "utf8");
    return approvalScopeSchema.parse(JSON.parse(raw));
  } catch (error) {
    if (isFileNotFoundError(error)) return { version: 1, scopes: [] };
    throw error;
  }
}

async function writeScopes(targetDir: string, scopes: ApprovalScopeFile): Promise<void> {
  await atomicWriteJson(scopePath(targetDir), scopes);
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function normalizeKind(kind: string): { ok: true; kind: ApprovalKind } | { ok: false } {
  const parsed = ApprovalKindSchema.safeParse(kind);
  return parsed.success ? { ok: true, kind: parsed.data } : { ok: false };
}

function refusal(kind: string): ApprovalResult {
  return {
    ok: false,
    kind: null,
    approval: null,
    resources: [],
    acceptedKinds: approvalKinds,
    message: `Unknown approval kind "${kind}". Accepted kinds: ${approvalKinds.join(", ")}. Nothing was recorded.`
  };
}

function newApprovalId(): string {
  return `APR-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function resourcesOf(input: ApprovalRequestInput): string[] {
  return [...new Set((input.resources ?? []).map((resource) => resource.trim()).filter((resource) => resource.length > 0))];
}

async function audit(repository: ArtifactRepository, state: State, event: string, details: Record<string, unknown>): Promise<void> {
  await repository.appendAuditEvent({
    id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    runId: null,
    event,
    phase: state.phase,
    occurredAt: new Date().toISOString(),
    actor: "tool",
    details
  });
}

/** The approval request a caller would record, if an equivalent pending one is absent. */
export interface PendingApprovalLookup {
  readonly id: string;
  readonly kind: ApprovalKind;
  readonly resources: readonly string[];
  readonly relatedArtifacts: readonly string[];
}

/**
 * Lists every pending request with the resources it covers. A caller that has
 * just driven a worker reads this to tell "the worker stopped for an approval"
 * apart from "the worker finished nothing at all".
 */
export async function listPendingApprovals(targetDir: string): Promise<PendingApprovalLookup[]> {
  const repository = new ArtifactRepository(targetDir);
  const state = await repository.readState();
  if (state === null) return [];
  const scopes = await readScopes(targetDir);
  return state.approvals.records
    .filter((record) => record.status === "pending")
    .map((record) => ({
      id: record.id,
      kind: record.kind,
      resources: scopes.scopes.find((candidate) => candidate.id === record.id)?.resources ?? [],
      relatedArtifacts: [...record.relatedArtifacts]
    }));
}

/**
 * Finds an existing pending request that covers exactly the same kind and
 * resources. A caller that is about to request an approval uses this first so a
 * repeated run reports the original request instead of piling up duplicates.
 */
export async function findPendingApproval(input: {
  readonly targetDir: string;
  readonly kind: string;
  readonly resources?: readonly string[];
}): Promise<PendingApprovalLookup | null> {
  const normalized = normalizeKind(input.kind);
  if (!normalized.ok) return null;
  const repository = new ArtifactRepository(input.targetDir);
  const state = await repository.readState();
  if (state === null) return null;

  const wanted = [...new Set((input.resources ?? []).map((resource) => resource.trim()).filter((resource) => resource.length > 0))].sort();
  const scopes = await readScopes(input.targetDir);
  for (const record of state.approvals.records) {
    if (record.kind !== normalized.kind || record.status !== "pending") continue;
    const scope = scopes.scopes.find((candidate) => candidate.id === record.id);
    const resources = scope?.resources ?? [];
    const same = resources.length === wanted.length && [...resources].sort().every((resource, index) => resource === wanted[index]);
    if (same) return { id: record.id, kind: record.kind, resources, relatedArtifacts: [...record.relatedArtifacts] };
  }
  return null;
}

/**
 * Requests an approval. A valid kind records a `pending` record and returns it;
 * a kind outside the ten is refused and nothing is written.
 */
export async function hf_request_approval(input: ApprovalRequestInput): Promise<ApprovalResult> {
  const normalized = normalizeKind(input.kind);
  if (!normalized.ok) return refusal(input.kind);

  const repository = new ArtifactRepository(input.targetDir);
  const state = await repository.readState();
  if (state === null) {
    return {
      ok: false,
      kind: normalized.kind,
      approval: null,
      resources: [],
      acceptedKinds: approvalKinds,
      message: "HyperFlow is not initialized: missing .hyperflow/state.json. Nothing was recorded."
    };
  }

  const resources = resourcesOf(input);
  const now = new Date().toISOString();
  const record: ApprovalRecord = {
    id: newApprovalId(),
    kind: normalized.kind,
    status: "pending",
    requestedAt: now,
    resolvedAt: null,
    reason: input.reason === undefined || input.reason === null || input.reason.trim() === "" ? null : input.reason,
    relatedArtifacts: resources.filter((resource) => isArtifactId(resource))
  };

  const next: State = {
    ...state,
    updatedAt: now,
    approvals: { ...state.approvals, records: [...state.approvals.records, record] }
  };
  await repository.writeState(next);

  const scopes = await readScopes(input.targetDir);
  const without = scopes.scopes.filter((scope) => scope.id !== record.id);
  await writeScopes(input.targetDir, {
    version: 1,
    scopes: [...without, { id: record.id, kind: record.kind, resources }]
  });

  await audit(repository, next, "approval.requested", {
    approvalId: record.id,
    kind: record.kind,
    resources,
    requestedAt: now
  });

  return {
    ok: true,
    kind: record.kind,
    approval: record,
    resources,
    acceptedKinds: approvalKinds,
    message: `Recorded a pending ${record.kind} approval (${record.id}) covering ${resources.length === 0 ? "no named resources" : resources.join(", ")}.`
  };
}

function decisionToStatus(decision: string): "approved" | "rejected" | null {
  const normalized = decision.trim().toLowerCase();
  if (["approve", "approved", "grant", "granted", "allow", "yes"].includes(normalized)) return "approved";
  if (["deny", "denied", "reject", "rejected", "refuse", "refused", "no"].includes(normalized)) return "rejected";
  return null;
}

/**
 * Resolves a pending approval. A grant records `approved` with `resolvedAt`;
 * a refusal records `rejected`. Both survive a restart because the record is
 * written to `state.json`.
 */
export async function hf_resolve_approval(input: ApprovalResolveInput): Promise<ApprovalResult> {
  const status = decisionToStatus(input.decision);
  if (status === null) {
    return {
      ok: false,
      kind: null,
      approval: null,
      resources: [],
      acceptedKinds: approvalKinds,
      message: `Unknown decision "${input.decision}". Use "approved" or "rejected". Nothing was recorded.`
    };
  }

  const repository = new ArtifactRepository(input.targetDir);
  const state = await repository.readState();
  if (state === null) {
    return {
      ok: false,
      kind: null,
      approval: null,
      resources: [],
      acceptedKinds: approvalKinds,
      message: "HyperFlow is not initialized: missing .hyperflow/state.json. Nothing was recorded."
    };
  }

  const index = state.approvals.records.findIndex((record) => record.id === input.approvalId);
  const existing = index === -1 ? null : state.approvals.records[index];
  if (existing === undefined || existing === null) {
    return {
      ok: false,
      kind: null,
      approval: null,
      resources: [],
      acceptedKinds: approvalKinds,
      message: `Approval ${input.approvalId} was not found. Nothing was recorded.`
    };
  }

  if (existing.status !== "pending") {
    return {
      ok: false,
      kind: existing.kind,
      approval: existing,
      resources: [],
      acceptedKinds: approvalKinds,
      message: `Approval ${input.approvalId} is already ${existing.status}; nothing was resolved.`
    };
  }

  const scopes = await readScopes(input.targetDir);
  const scope = scopes.scopes.find((candidate) => candidate.id === existing.id);
  const now = new Date().toISOString();
  const updated: ApprovalRecord = {
    ...existing,
    status,
    resolvedAt: now,
    reason: input.reason === undefined || input.reason === null || input.reason.trim() === "" ? existing.reason : input.reason
  };

  const records = [...state.approvals.records];
  records[index] = updated;
  const next: State = { ...state, updatedAt: now, approvals: { ...state.approvals, records } };
  await repository.writeState(next);

  await audit(repository, next, status === "approved" ? "approval.granted" : "approval.rejected", {
    approvalId: updated.id,
    kind: updated.kind,
    resources: scope?.resources ?? [],
    resolvedAt: now
  });

  return {
    ok: true,
    kind: updated.kind,
    approval: updated,
    resources: scope?.resources ?? [],
    acceptedKinds: approvalKinds,
    message: `${status === "approved" ? "Granted" : "Rejected"} the ${updated.kind} approval (${updated.id}).`
  };
}

function isArtifactId(value: string): boolean {
  return /^(?:SPEC-(?:\d{4}|BUG-\d{4}|REFACTOR-\d{4})|Q-\d{4}|DEC-\d{4}|PLAN-\d{4}|TASK-\d{4})$/.test(value);
}

function covers(granted: string, target: string): boolean {
  if (granted === target) return true;
  if (granted.includes("*") || granted.includes("?")) return matchesPathGlob(granted, target);
  return false;
}

/**
 * The predicate the permission layer uses. A grant authorises an operation
 * only when its kind matches, its state record is `approved`, and its scoped
 * resources cover every target the caller names.
 */
export async function hf_has_approval(input: ApprovalLookupInput): Promise<ApprovalLookupResult> {
  const normalized = normalizeKind(input.kind);
  if (!normalized.ok) {
    return {
      ok: false,
      allowed: false,
      kind: null,
      resource: input.resource ?? null,
      approvalId: null,
      message: `Unknown approval kind "${input.kind}". Accepted kinds: ${approvalKinds.join(", ")}.`
    };
  }

  const repository = new ArtifactRepository(input.targetDir);
  const state = await repository.readState();
  if (state === null) {
    return {
      ok: true,
      allowed: false,
      kind: normalized.kind,
      resource: input.resource ?? null,
      approvalId: null,
      message: "No approval is recorded because the project is not initialized."
    };
  }

  const target = input.resource === undefined || input.resource === null || input.resource.trim() === "" ? null : input.resource;
  const scopes = await readScopes(input.targetDir);
  const approved = state.approvals.records.filter((record) => record.kind === normalized.kind && record.status === "approved");

  for (const record of approved) {
    const scope = scopes.scopes.find((candidate) => candidate.id === record.id);
    const resources = scope?.resources ?? [];
    if (target === null) {
      return {
        ok: true,
        allowed: true,
        kind: normalized.kind,
        resource: null,
        approvalId: record.id,
        message: `An approved ${normalized.kind} grant is recorded (${record.id}).`
      };
    }

    if (resources.some((resource) => covers(resource, target))) {
      return {
        ok: true,
        allowed: true,
        kind: normalized.kind,
        resource: target,
        approvalId: record.id,
        message: `The ${normalized.kind} grant ${record.id} covers ${target}.`
      };
    }
  }

  return {
    ok: true,
    allowed: false,
    kind: normalized.kind,
    resource: target,
    approvalId: null,
    message:
      target === null
        ? `No approved ${normalized.kind} grant is recorded.`
        : `No approved ${normalized.kind} grant covers ${target}; a grant for another resource does not authorise this operation.`
  };
}
