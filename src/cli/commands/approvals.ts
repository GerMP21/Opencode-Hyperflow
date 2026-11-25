import { hf_resolve_approval } from "../../tools/approvals.js";

/**
 * The human resolution path for approvals.
 *
 * A worker requests an approval through `hf_request_approval` and stops. This
 * command is how the user grants or rejects it. It is deliberately not exposed
 * as a model tool: the decision belongs to the human, not to the model that
 * asked for it.
 */

export interface ApprovalsCliOptions {
  target: string;
  decision: "approve" | "reject";
  approvalId: string;
  reason?: string;
}

export interface ApprovalsCliResult {
  ok: boolean;
  command: "approvals";
  approvalId: string;
  kind: string | null;
  status: string | null;
  resources: string[];
  message: string;
}

export async function runApprovalsCli(options: ApprovalsCliOptions): Promise<ApprovalsCliResult> {
  const result = await hf_resolve_approval({
    targetDir: options.target,
    approvalId: options.approvalId,
    decision: options.decision,
    ...(options.reason === undefined ? {} : { reason: options.reason })
  });

  return {
    ok: result.ok,
    command: "approvals",
    approvalId: options.approvalId,
    kind: result.kind,
    status: result.approval?.status ?? null,
    resources: [...result.resources],
    message: result.message
  };
}
