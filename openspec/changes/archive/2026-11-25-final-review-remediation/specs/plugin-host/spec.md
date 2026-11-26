# Spec Delta

## ADDED Requirements

### Requirement: Host diagnostics prefer the packaged range

Host diagnostics SHALL judge the host contract from the range the plugin package actually ships. A project-level declaration MUST be reported as a detail and MUST NOT decide the verdict on its own. When the packaged range is unavailable, diagnostics MAY fall back to the project declaration.

#### Scenario: Project declares a different range

- **WHEN** the packaged range is in the audited minor and the project declares an older or newer `@opencode/plugin` dependency
- **THEN** the host check passes on the packaged range and reports the project declaration as a detail rather than failing

#### Scenario: Packaged range is missing

- **WHEN** the packaged range cannot be read
- **THEN** diagnostics fall back to the project declaration and report the source

#### Scenario: Audited minor mismatch in the packaged range

- **WHEN** the packaged range itself is outside the audited minor
- **THEN** the existing mismatch report is produced
