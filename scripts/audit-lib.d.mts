export interface Advisory {
  title?: string;
  url?: string;
  severity?: string;
  range?: string;
}

export interface Vulnerability {
  name?: string;
  severity?: string;
  isDirect?: boolean;
  via?: Array<string | Advisory>;
  effects?: string[];
  fixAvailable?: boolean | { version?: string };
}

export interface AllowlistEntry {
  package: string;
  advisory: string;
}

export interface Finding {
  package: string;
  severity: string;
  advisories: string[];
  owners: string[];
  fixedIn: string | null;
}

export interface AuditClassification {
  ok: boolean;
  direct: Finding[];
  transitive: Finding[];
  allowed: Finding[];
  staleAllowlist: AllowlistEntry[];
}

export const BLOCKING_SEVERITIES: string[];
export function isBlockingSeverity(severity: string): boolean;
export function classifyAudit(
  report: { vulnerabilities?: Record<string, Vulnerability> },
  allowlist?: AllowlistEntry[]
): AuditClassification;
export function describeFinding(finding: Finding): string;
