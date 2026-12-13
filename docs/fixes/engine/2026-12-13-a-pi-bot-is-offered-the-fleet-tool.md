## engine · 2026-12-13 — a pi agent is offered the hall's fleet tool

### Why
A pi agent is started with `--tools <its built-in tools>`. On pi 1.10.0 that allowlist also hides every MCP tool whose
exposure is `direct`, so none of the hall's `hq` tools reached the model. In a test hall, asked "How is the fleet
going?", the agent never called `fleet_status` and ran shell commands to find out.

### What changed
`server/src/pi-engine.ts` adds `mcp__hq__fleet_status`, and only that tool, to an allowlist that already exists, which
is the allowlist of an agent with file or terminal tools.

A plain agent (no file, no terminal) is unchanged: it is started with `--no-builtin-tools` and no `--tools`, so it keeps
every one of the hall's `hq` tools, `fleet_status` included. It must have no allowlist: pi 1.10.0 hides every other MCP
tool as soon as any `mcp__` entry is allowlisted (`dist/core/agent-session.js:238`).

**Not changed:** the hall's other `hq` tools stay hidden from a pi agent that has an allowlist. Opening them widens what
such an agent can do, so it is left as its own decision.

### Test
`server/test/pi-engine.test.ts` checks that an agent with tools names that one MCP tool and no other, and that a plain
agent is started with no `--tools` list.

Live, in a sandboxed test hall with a stub board door and a local model on pi 1.10.0: an agent with file and terminal
tools and a plain agent each called `mcp__hq__fleet_status`, and the plain agent was still offered `stay_silent` and
`send_to_bot`.

### Files
`server/src/pi-engine.ts`, `server/test/pi-engine.test.ts`
