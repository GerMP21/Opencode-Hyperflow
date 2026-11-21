---
name: ci-gate-designer
description: Derives CI quality gates from the detected stack and the project's own gate configuration
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill when a project needs generated CI that enforces the same quality gates HyperFlow verifies locally, using the project's real commands and no deploy stage.

## Derivation Rules

- Read the detected stack and package manager from `.hyperflow/state.json` and the commands from `.hyperflow/test-map.json`.
- Read required-ness, thresholds, and maximums from the project's gate configuration; do not assume defaults when the project overrides them.
- Emit only stages the project supports; state a missing capability in a comment rather than a no-op step.
- Never emit a fixed script body that ignores detection; every command must trace to the stack or the project's configuration.
- Generate through `hf_generate_ci` and keep the output in `.hyperflow/ci/`.

## Stage Rules

- Include install, lint, typecheck, unit, integration, and build where the project defines them.
- Add BDD, coverage, fuzz smoke, and security steps when their gates are configured.
- Run install from the lockfile with a frozen or reproducible install mode.
- Fail the coverage step below the configured threshold and report the measured value.
- Run the security step when `securityReviewPasses` is required, and fail the build on a blocking finding.

## Fuzz and Optional Gates

- Configure the fuzz smoke step as non-blocking unless the fuzz gate is marked required.
- Make a required fuzz gate fail the build, because the project's configuration makes it blocking.
- Keep non-required gates visible in the pipeline output without failing the build.

## Prohibited Steps

- Emit no deploy, publish, release-creation, or tag job.
- Reference no production credential or protected environment from any automatic job.
- Do not add a manual-deploy job that is enabled by default.

## Output

- `.hyperflow/ci/github-actions.yml` or `.hyperflow/ci/gitlab-ci.yml`, one file per detected provider only.
- A mapping from each stage to the gate it enforces.

## Quality Checklist

- Every command is derived from detection or project configuration.
- Every required gate has a corresponding failing step.
- Fuzz smoke is non-blocking unless configured otherwise.
- No deploy or publish path exists, even commented in as runnable.
- Only detected providers produce files.
