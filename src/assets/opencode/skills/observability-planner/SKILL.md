---
name: observability-planner
description: Plans the minimum logs, metrics, traces, and health checks a change needs to be operable
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill when a change adds or alters a runtime path, so failures can be detected, attributed, and diagnosed in production without adding speculative telemetry.

## Coverage Rules

- Logs: one structured record at each decision point that changes outcome, with a stable event name and typed fields.
- Metrics: counters for requests and errors, a duration histogram for the main operation, and saturation or queue depth where a resource is bounded.
- Traces: a span per external call and per significant internal stage, with the operation name as the trace root.
- Health checks: liveness and readiness endpoints that reflect real dependencies, not a constant response.
- Correlation IDs: accepted from the caller when present, generated otherwise, and propagated to logs, spans, and outbound calls.
- Failure visibility: no swallowed exceptions; every handled failure emits an event with the reason and the affected identifier.

## Minimality Rules

- Instrument only paths this change introduces or alters; do not blanket the codebase.
- Prefer the observability stack the project already uses; ask before adding a vendor, SDK, or agent.
- Reuse existing log and metric names before creating new ones.
- Record the signal and the reason it is needed, so unused telemetry can be rejected in review.

## Safety Rules

- Never log secrets, tokens, passwords, full card numbers, or unnecessary personal data.
- Bound and redact high-cardinality or user-supplied values before they become metric labels.
- Keep telemetry off the hot path when it can block; failures to emit must not fail the request.
- Document the sampling decision when traces are sampled below full rate.

## Output

- Telemetry requirements expressed as acceptance criteria on the relevant spec, not as an implementation sketch.
- A checklist item per signal, naming event, metric, or endpoint and its expected fields.
- The observability checklist entry reused by `release-checklist-writer` at `.hyperflow/`.

## Quality Checklist

- Each signal answers a question an operator will actually ask.
- A failing dependency is visible without reading raw logs.
- Correlation IDs reach every log line and span for one request.
- No secret or unbounded user value is recorded.
- Signals reuse existing names where an equivalent exists.
