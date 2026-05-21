<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 * 
 * Purpose: Generate release notes.
 */

export interface ReleaseNotesResult {
  version: string;
  notes: string;
  changes: string[];
  breaking: string[];
  migrations: string[];
}

export async function generateReleaseNotes(
  _version: string,
  _projectPath: string
): Promise<ReleaseNotesResult> {
  throw new Error("Not implemented: generateReleaseNotes");
}
