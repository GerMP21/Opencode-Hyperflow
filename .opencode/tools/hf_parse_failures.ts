// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";

export default tool({
  description: "Compress raw test or verification failure logs into a concise, actionable failure summary.",
  args: {
    log: tool.schema.string().describe("Raw failure log text"),
    maxSummaryLines: tool.schema.number().optional().describe("Maximum compressed log lines to return (default: 20)"),
  },
  async execute(args) {
    const maxSummaryLines = Math.max(1, Math.floor(args.maxSummaryLines ?? 20));
    const lines = args.log.split(/\r?\n/).map((line) => line.trimEnd());
    const nonEmptyLines = lines.filter((line) => line.trim().length > 0);
    const failingCommand = extractFailingCommand(nonEmptyLines);
    const failingFiles = unique(nonEmptyLines.flatMap(extractFilePaths)).slice(0, 20);
    const failingAssertions = unique(nonEmptyLines.filter(isAssertionLine)).slice(0, 20);
    const likelyCause = inferLikelyCause(nonEmptyLines);
    const output = {
      failingCommand,
      failingFiles,
      failingAssertions,
      likelyCause,
      suggestedFix: suggestFix(likelyCause, failingFiles),
      compressedLog: selectRelevantLines(nonEmptyLines, maxSummaryLines).join("\n"),
    };

    return {
      title: "HyperFlow failure summary",
      output: JSON.stringify(output, null, 2),
      metadata: output,
    };
  },
});

function extractFailingCommand(lines: string[]): string | null {
  const commandLine = lines.find((line) => /(?:^|\s)(?:npm|pnpm|yarn|bun|npx|vitest|jest|pytest|go test|cargo test|tsc|eslint)\b/.test(line));
  return commandLine ?? null;
}

function extractFilePaths(line: string): string[] {
  const matches = line.match(/(?:[A-Za-z]:)?[^\s()'"`]+[.](?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|cs|rb|php|vue|svelte)(?::\d+)?(?::\d+)?/g);
  return matches ?? [];
}

function isAssertionLine(line: string): boolean {
  return /(?:AssertionError|Expected|expected|Received|received|FAIL|FAILED|Error:|\bthrows?\b|\btoEqual\b|\btoBe\b|\bassert)/.test(line);
}

function inferLikelyCause(lines: string[]): string {
  const text = lines.join("\n");
  if (/Cannot find module|Module not found|ERR_MODULE_NOT_FOUND/.test(text)) return "Missing module, wrong import path, or dependency not installed.";
  if (/SyntaxError|Unexpected token|ParseError/.test(text)) return "Syntax or parser error in the reported file.";
  if (/TypeError|TS\d{4}|type error/i.test(text)) return "Type mismatch or invalid runtime value in the failing path.";
  if (/timeout|timed out|Exceeded timeout/i.test(text)) return "Test timed out, likely due to async work, polling, deadlock, or slow IO.";
  if (/Expected|expected|AssertionError|toEqual|toBe/.test(text)) return "Assertion mismatch between expected behavior and actual output.";
  if (/lint|eslint|prettier/i.test(text)) return "Static analysis or formatting rule failure.";
  if (/coverage/i.test(text)) return "Coverage threshold failure.";
  return "Failure cause is unclear from the log; inspect the first error and failing file above.";
}

function suggestFix(likelyCause: string, failingFiles: string[]): string {
  const fileHint = failingFiles.length > 0 ? ` Start with ${failingFiles[0]}.` : " Start with the first stack trace entry.";
  if (likelyCause.includes("Missing module")) return `Verify the import path and dependency declaration.${fileHint}`;
  if (likelyCause.includes("Syntax")) return `Fix the syntax error reported by the parser.${fileHint}`;
  if (likelyCause.includes("Type")) return `Align the implementation, types, and test inputs with the expected contract.${fileHint}`;
  if (likelyCause.includes("timed out")) return `Make async operations deterministic and ensure promises, timers, or servers are cleaned up.${fileHint}`;
  if (likelyCause.includes("Assertion")) return `Compare the assertion expectation with current behavior, then update the implementation unless the spec/test is wrong.${fileHint}`;
  if (likelyCause.includes("Static analysis")) return `Apply the reported lint or formatting fix without changing behavior.${fileHint}`;
  if (likelyCause.includes("Coverage")) return `Add meaningful tests around uncovered required behavior or adjust thresholds only with approval.${fileHint}`;
  return `Inspect the compressed log and rerun the smallest failing command after each fix.${fileHint}`;
}

function selectRelevantLines(lines: string[], maxLines: number): string[] {
  const relevant = lines.filter((line) => isAssertionLine(line) || extractFilePaths(line).length > 0 || /(?:FAIL|FAILED|Error|Command failed|exit code)/i.test(line));
  return (relevant.length > 0 ? relevant : lines).slice(0, maxLines);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
