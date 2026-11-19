<!-- hyperflow-managed version=1 -->
---
description: Prepare release artifacts and generate CI/deployment configuration
agent: release-guardian
---

Prepare the project for release by generating release artifacts and deployment configuration.

Prerequisites:
- All quality gates must pass (phase VERIFIED or later)
- Code review must be approved

Steps:
1. Use hf_generate_ci to create CI/CD workflows for:
   - Automated testing
   - Build pipeline
   - Deployment stages
2. Use hf_generate_release_notes to create changelog from:
   - Completed tasks
   - Merged changes
   - Version information
3. Verify deployment readiness:
   - All tests pass
   - Documentation complete
   - Configuration correct
4. Generate rollback procedures

Release artifacts:
- CI/CD configuration (.github/workflows/, .gitlab-ci.yml, etc.)
- Release notes/CHANGELOG.md
- Version tags
- Deployment scripts

After shipping, the workflow state will be SHIP_READY.

This prepares the project for production deployment but does not deploy automatically.

Next steps:
- Deploy manually or via CI/CD
- Generate handoff: Run /hf-handoff
