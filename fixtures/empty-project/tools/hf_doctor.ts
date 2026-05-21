<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 * 
 * Purpose: Run doctor checks on HyperFlow installation.
 */

export interface DoctorCheck {
  name: string;
  passed: boolean;
  message: string;
  severity: 'error' | 'warning' | 'info';
}

export interface DoctorResult {
  healthy: boolean;
  checks: DoctorCheck[];
  summary: string;
}

export async function doctor(_projectPath: string): Promise<DoctorResult> {
  throw new Error("Not implemented: doctor");
}
