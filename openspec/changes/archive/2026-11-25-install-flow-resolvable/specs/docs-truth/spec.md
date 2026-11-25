# Spec Delta

## MODIFIED Requirements

### Requirement: Documented install path is executable

Installation, upgrade, and troubleshooting instructions SHALL match what the installer and the host actually do. Every documented command, flag, and resulting path MUST be reproducible as written, and instructions for behavior the installer does not perform MUST be removed. The install path MUST include adding the implementation package as a project dependency before the installer registers the plugin directory.

#### Scenario: Following the README reproduces the documented tree

- **WHEN** a reader follows the documented install steps in a clean repository
- **THEN** the resulting files and directories are the ones the documentation lists, with none extra and none missing, and the installed plugin entry imports successfully

#### Scenario: Documented path is never created

- **WHEN** a document claims the installer creates a specific package file inside the OpenCode directory
- **THEN** that claim is removed or corrected, because no install path creates it

#### Scenario: Package step is missing

- **WHEN** a reader runs the installer without adding the package dependency
- **THEN** the installer refuses and names the missing step
