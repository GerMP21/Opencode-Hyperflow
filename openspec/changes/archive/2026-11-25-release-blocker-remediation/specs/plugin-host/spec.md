# Spec Delta

## ADDED Requirements

### Requirement: Host minor mismatch is reported

Diagnostics SHALL compare the host SDK range a project declares with the minor the release was audited against, and MUST report a mismatch instead of treating every 2.x range as supported.

#### Scenario: Declared minor matches the audited minor

- **WHEN** diagnostics read a declared `@opencode/plugin` range in the audited minor
- **THEN** the host contract check passes and names the minor

#### Scenario: Declared minor is newer

- **WHEN** diagnostics read a declared range outside the audited minor, such as `^2.4.0`
- **THEN** the check reports a warning naming the declared range and the audited minor, and does not claim the range is supported
