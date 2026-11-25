export function findStaleMarkers(content: string): string[];
export function findBrokenLinks(rootDir: string, page: string, content: string): Array<{ page: string; target: string }>;
export function schemaVersionFromSource(source: string): number | null;
export function documentedSchemaVersion(markdown: string): number | null;
export function approvalKindsFromSource(source: string): string[];
export function missingApprovalKinds(markdown: string, kinds: readonly string[]): string[];
