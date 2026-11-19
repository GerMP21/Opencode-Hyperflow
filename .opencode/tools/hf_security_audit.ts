// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_security_audit } from "opencode-hyperflow/dist/tools/security.js";

export default tool({
  description: "Scan project for security issues including secrets, dangerous patterns, and vulnerabilities. Generates security report.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    paths: tool.schema.array(tool.schema.string()).optional().describe("Specific paths to scan (scans entire project if not specified)"),
  },
  async execute(args, context) {
    const result = await hf_security_audit({
      targetDir: args.targetDir,
      paths: args.paths,
    });
    
    return {
      success: result.ok,
      passed: result.ok,
      findings: result.findings,
      summary: result.summary,
    };
  },
});
