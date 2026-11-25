# Spec Delta

## ADDED Requirements

### Requirement: A completed install produces a loadable plugin

The installer SHALL verify that the plugin directory it registers can resolve the `opencode-hyperflow` package from its own location. When it cannot, the install MUST fail with a blocker that names the exact package command to run, and MUST NOT report success or leave a registration the host cannot load.

#### Scenario: Package is present

- **WHEN** `opencode-hyperflow` resolves from the installed plugin directory
- **THEN** the install completes and the plugin entry imports successfully

#### Scenario: Package is absent

- **WHEN** the package does not resolve from the installed plugin directory
- **THEN** the install exits non-zero, names `npm install --save-dev opencode-hyperflow`, and reports no successful install

### Requirement: Doctor fails on an unresolvable plugin package

`doctor` SHALL report an unresolvable plugin package as a failure, because the host cannot load the plugin. It MUST NOT exit success while the registered entry cannot import its implementation.

#### Scenario: Unresolved package is a failure

- **WHEN** the plugin directory exists but `opencode-hyperflow` does not resolve from it
- **THEN** `PLUGIN_PACKAGE_UNRESOLVED` is a failing check and the doctor exit code is non-zero

#### Scenario: Resolved package passes

- **WHEN** the package resolves from the plugin directory
- **THEN** the check passes and the doctor can return success when no other check fails
