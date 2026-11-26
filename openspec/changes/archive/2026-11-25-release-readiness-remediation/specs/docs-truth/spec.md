# Spec Delta

## MODIFIED Requirements

### Requirement: Counts match the installed set

Every document that states an asset count — agents, commands, skills, tools, or plugins — SHALL state the number the shipped installer actually installs. The documentation check MUST derive each count from the shipped registry or asset tree rather than a hardcoded literal, and MUST check the identifiers the documents name, including quality-gate identifiers and documented command-line flags, not only row totals. A count or identifier that diverges from the shipped set MUST fail the check rather than pass silently.

#### Scenario: Agent count is exactly what installs

- **WHEN** the shipped installer installs a number of agents
- **THEN** the README and every guide that names an agent count state that same number

#### Scenario: Drift is caught

- **WHEN** a document states a command, skill, tool, or plugin count that differs from the installed set
- **THEN** the documentation check fails and names the document, the claimed value, and the measured value

#### Scenario: Gate identifier drift is caught

- **WHEN** a document names a quality gate that the code does not evaluate, or omits one it does
- **THEN** the documentation check fails and names the document and the unmatched identifier

### Requirement: Documented install path is executable

Installation, upgrade, and troubleshooting instructions SHALL match what the installer and the host actually do. Every documented command, flag, and resulting path MUST be reproducible as written, and instructions for behavior the installer does not perform MUST be removed. The install path MUST include adding the implementation package as a project dependency before the installer registers the plugin directory. Every flag a document presents as supported MUST be accepted by the command-line parser.

#### Scenario: Following the README reproduces the documented tree

- **WHEN** a reader follows the documented install steps in a clean repository
- **THEN** the resulting files and directories are the ones the documentation lists, with none extra and none missing, and the installed plugin entry imports successfully

#### Scenario: Documented path is never created

- **WHEN** a document claims the installer creates a specific package file inside the OpenCode directory
- **THEN** that claim is removed or corrected, because no install path creates it

#### Scenario: Package step is missing

- **WHEN** a reader runs the installer without adding the package dependency
- **THEN** the installer refuses and names the missing step

#### Scenario: Documented flag is rejected by the parser

- **WHEN** a document presents a command-line flag the parser does not accept
- **THEN** the documentation check fails and names the page, the command, and the flag
