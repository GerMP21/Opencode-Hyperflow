/**
 * Production audit classification.
 *
 * `npm audit --omit=dev --json` reports every advisory in the production tree,
 * including ones that arrive through a dependency of a dependency. Failing on
 * all of them makes the gate permanently red and useless; ignoring them hides a
 * real direct advisory. The split that matters is direct versus transitive: a
 * direct production dependency is this repository's to fix, an upstream one is
 * reported with the package that pulls it in.
 *
 * Keep this module pure so the classification is testable with fixtures and the
 * runner only owns process spawning and exit codes.
 */

export const BLOCKING_SEVERITIES = ["high", "critical"];

/**
 * @typedef {{ title?: string, url?: string, severity?: string, range?: string }} Advisory
 * @typedef {{ name?: string, severity?: string, isDirect?: boolean, via?: Array<string | Advisory>, effects?: string[], fixAvailable?: boolean | { version?: string } }} Vulnerability
 * @typedef {{ package: string, advisory: string }} AllowlistEntry
 * @typedef {{ package: string, severity: string, advisories: string[], owners: string[], fixedIn: string | null }} Finding
 */

/** @param {string} severity */
export function isBlockingSeverity(severity) {
  return BLOCKING_SEVERITIES.includes(severity);
}

/** @param {Vulnerability} vulnerability */
function advisoriesOf(vulnerability) {
  return (vulnerability.via ?? []).filter((entry) => typeof entry === "object");
}

/** @param {Vulnerability} vulnerability */
function fixedInOf(vulnerability) {
  const fixed = vulnerability.fixAvailable;
  return typeof fixed === "object" && typeof fixed.version === "string" ? fixed.version : null;
}

/** @param {AllowlistEntry} entry @param {Finding} finding */
function isAllowed(entry, finding) {
  if (entry.package !== finding.package) return false;
  return finding.advisories.some((advisory) => advisory.includes(entry.advisory));
}

/**
 * @param {{ vulnerabilities?: Record<string, Vulnerability> }} report
 * @param {AllowlistEntry[]} allowlist
 * @returns {{ ok: boolean, direct: Finding[], transitive: Finding[], allowed: Finding[], staleAllowlist: AllowlistEntry[] }}
 */
export function classifyAudit(report, allowlist = []) {
  const vulnerabilities = report.vulnerabilities ?? {};
  /** @type {Finding[]} */ const direct = [];
  /** @type {Finding[]} */ const transitive = [];
  /** @type {Finding[]} */ const allowed = [];
  /** @type {Set<string>} */ const matched = new Set();

  for (const vulnerability of Object.values(vulnerabilities)) {
    const severity = vulnerability.severity ?? "";
    if (!isBlockingSeverity(severity)) continue;
    const advisories = advisoriesOf(vulnerability);
    const finding = {
      package: vulnerability.name ?? "unknown",
      severity,
      advisories: advisories.map((advisory) => advisory.url ?? advisory.title ?? "unnamed advisory"),
      owners: vulnerability.effects ?? [],
      fixedIn: fixedInOf(vulnerability)
    };

    const entries = allowlist.filter((entry) => isAllowed(entry, finding));
    if (entries.length > 0) {
      for (const entry of entries) matched.add(`${entry.package}:${entry.advisory}`);
      allowed.push(finding);
      continue;
    }
    if (vulnerability.isDirect === true) direct.push(finding);
    else transitive.push(finding);
  }

  const staleAllowlist = allowlist.filter((entry) => !matched.has(`${entry.package}:${entry.advisory}`));
  return { ok: direct.length === 0 && staleAllowlist.length === 0, direct, transitive, allowed, staleAllowlist };
}

/** @param {Finding} finding */
export function describeFinding(finding) {
  const advisories = finding.advisories.length === 0 ? "no advisory id" : finding.advisories.join(", ");
  const owners = finding.owners.length === 0 ? "" : ` via ${finding.owners.join(", ")}`;
  const fix = finding.fixedIn === null ? "" : `; fixed in ${finding.fixedIn}`;
  return `${finding.package} (${finding.severity})${owners}: ${advisories}${fix}`;
}
