# Spec Delta

## MODIFIED Requirements

### Requirement: Teardown releases resources

When the host unloads or replaces the plugin, the plugin SHALL release every subscription, watcher, timer, and hook it created, and MUST NOT write workflow state during teardown. When setup fails after some registrations have been made, those registrations MUST be released in reverse order before the failure is reported.

#### Scenario: Reload does not duplicate hooks

- **WHEN** the plugin is unloaded and loaded again within one host process
- **THEN** each hook, subscription, and command is registered exactly once

#### Scenario: Teardown leaves state untouched

- **WHEN** the host unloads the plugin
- **THEN** no `.hyperflow/` file is modified and no background work continues

#### Scenario: Failed setup releases what it registered

- **WHEN** setup fails after registering tools, commands, skills, or hooks
- **THEN** every registration made before the failure is disposed in reverse order before the failure is reported, and no surface stays live
