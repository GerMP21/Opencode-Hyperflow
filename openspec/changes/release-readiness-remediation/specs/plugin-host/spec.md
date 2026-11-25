# Spec Delta

## MODIFIED Requirements

### Requirement: OpenCode 2 plugin contract

The package SHALL export a plugin definition that the OpenCode 2 host loads at startup, and MUST NOT rely on the retired V1 plugin signature or V1 hook names. One load SHALL register the plugin's tools, commands, skills, session hooks, and event subscriptions. The declared host SDK range MUST be pinned to a minor whose surface the repository's conformance check covers, and the package MUST NOT accept a newer minor without that check.

#### Scenario: Host loads the plugin

- **WHEN** the host starts in a project where the HyperFlow package is registered
- **THEN** the session exposes the HyperFlow tools, commands, and skills, and every hook name the plugin uses is one the OpenCode 2 contract defines

#### Scenario: A V1 implementation is present

- **WHEN** a plugin implementation declares a V1 signature or V1 hook name
- **THEN** it is rejected at load time and diagnostics report the plugin as not registered, instead of the session silently exposing zero hooks

#### Scenario: Newer host minor is not accepted silently

- **WHEN** the installed host SDK is newer than the minor the conformance check covers
- **THEN** the mismatch is reported before load, rather than the plugin running against an unaudited surface

#### Scenario: Every host call is covered by a signature

- **WHEN** the conformance check runs
- **THEN** every host method and hook name the plugin uses is checked against the installed declarations, including the experimental session surface
