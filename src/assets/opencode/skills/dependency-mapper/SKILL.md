---
name: dependency-mapper
description: Maps internal and external dependencies into blocked and parallelizable task groups
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill after tasks exist or alongside task-dag-builder to expose ordering constraints, parallel work, and risky dependencies across the project.

## Required Output

- **Dependency graph**: nodes for tasks or components, edges with a stated reason.
- **Blocked tasks**: tasks waiting on a prerequisite, with the blocking edge named.
- **Parallelizable tasks**: groups with no ordering constraint between members.
- **Risky dependencies**: edges whose failure, delay, or version change threatens the plan.

## Mapping Rules

- Separate internal dependencies (code, data, approvals) from external ones (services, packages, providers).
- Add an edge only when the downstream item truly cannot start; state the reason on every edge.
- Name the blocking artifact, task ID, spec ID, or external system for each edge.
- Compute ready, blocked, and parallelizable groups from the graph; never assign them by intuition.
- Detect cycles and report them as blockers instead of silently breaking them.
- Mark a dependency risky when it is unversioned, unowned, externally scheduled, credential-gated, or likely to change.
- Record missing dependencies as open questions or approval requests; do not install packages.
- Persist the result through `hf_write_tasks` so `dependsOn` and blocked state match the graph.

## Multi-Repository Rules

- Read the workspace manifest as the authority for which repositories exist and their roles.
- Allow a dependency to cross registered repositories; name both the source and target repository and task.
- Bind every task to a registered repository; default an unbound task to the primary repository.
- Refuse a dependency or task that names an unregistered repository and report the name.
- Keep one task graph for the workspace; do not create a separate graph per repository.

## Artifact Conventions

- Task state: `.hyperflow/tasks.json` with `tasks`, `blocked`, and `completed`.
- Repository membership: the workspace manifest; never infer it by scanning the filesystem.

## Quality Checklist

- Every blocked task names its blocker.
- Every parallel group is justified by the absence of an edge.
- Cross-repository edges name both repositories and both tasks.
- Cycles and risky edges are visible before dispatch.
- The graph has no dependency on an unregistered repository.
