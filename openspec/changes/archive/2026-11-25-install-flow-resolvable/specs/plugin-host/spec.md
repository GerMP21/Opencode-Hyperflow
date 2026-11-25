# Spec Delta

## ADDED Requirements

### Requirement: The registered plugin directory resolves its package

A registered plugin directory SHALL be able to import the implementation package it re-exports. The host loads the directory, not the package, so an entry that cannot resolve `opencode-hyperflow` MUST be treated as an installation failure rather than a registered plugin.

#### Scenario: Entry imports

- **WHEN** the host loads `.opencode/plugins/hyperflow/index.js`
- **THEN** it resolves `opencode-hyperflow`, imports the plugin definition, and registers the tools, commands, skills, and hooks

#### Scenario: Entry cannot resolve

- **WHEN** the package is absent from the project
- **THEN** the install is reported as failed and the user is told to add the dependency, instead of the host silently exposing no hooks
