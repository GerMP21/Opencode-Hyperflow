<!-- hyperflow-managed version=1 -->
---
name: failure-log-compressor
description: Compresses noisy command and test logs into actionable failure summaries
---

## Purpose

Use this skill to turn long logs into concise debugging context without losing the facts needed for the next repair attempt.

## Required Output

Always produce:

```text
Failing command:
Failing files:
Failing assertions:
Likely root cause:
Suggested next action:
```

Include these optional fields when useful:

```text
Exit code:
Relevant stack frame:
Observed vs expected:
Attempts already made:
Log path:
```

## Compression Rules

- Keep the first meaningful error and the final failure summary.
- Remove repeated stack frames, progress bars, install noise, unrelated warnings, and duplicated errors.
- Preserve exact file paths, line numbers, assertion messages, command names, and exit codes.
- Separate primary failure from cascading failures.
- Identify uncertainty honestly; use "likely" when root cause is inferred.

## Quality Checklist

- The next agent can act without reading the raw log first.
- The summary prevents repeating already failed attempts.
- Important evidence remains traceable to command output or log path.
