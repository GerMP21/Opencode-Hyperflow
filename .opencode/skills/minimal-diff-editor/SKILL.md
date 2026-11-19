<!-- hyperflow-managed version=1 -->
---
name: minimal-diff-editor
description: Prevents broad AI rewrites by requiring local patches, preserved APIs, and modified-file explanations
---

## Purpose

Use this skill to keep changes focused, reviewable, and safe.

## Rules

- Prefer local patches over whole-file rewrites.
- Do not reformat unrelated files.
- Preserve public APIs unless the requirement explicitly demands a breaking change.
- Preserve existing naming, indentation, error handling, import style, and file organization.
- Explain every modified file and why it changed.
- Do not combine unrelated cleanup with feature or bugfix work.
- Do not move code unless movement is necessary for the task.

## Editing Process

1. Identify the smallest files and symbols needed for the task.
2. Read surrounding code before editing.
3. Patch only the relevant block.
4. Run focused verification.
5. Review the diff for accidental formatting or unrelated changes.

## Modified File Explanation

For every changed file, state:

- What changed.
- Why it was necessary.
- Which spec, task, bug, or acceptance criterion it supports.
- Which verification command covered it.

## Quality Checklist

- Diff contains no unrelated formatting churn.
- Public behavior changes are intentional and mapped to requirements.
- Reviewers can understand the change without inspecting unrelated files.
- The smallest practical change solves the problem.
