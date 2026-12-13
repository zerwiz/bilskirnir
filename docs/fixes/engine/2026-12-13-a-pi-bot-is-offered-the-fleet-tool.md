## engine · 2026-12-13 — a pi agent is offered the hall's fleet tool

### Why
A pi agent is started with `--tools <its built-in tools>`. On pi 1.10.0 that allowlist also hides every MCP tool whose
exposure is `direct`, so none of the hall's `hq` tools reached the model. In a test hall, asked "How is the fleet
going?", the agent never called `fleet_status` and ran shell commands to find out.

### What changed
`server/src/pi-engine.ts` adds `mcp__hq__fleet_status`, and only that tool, to the allowlist.

**Not changed:** the hall's other `hq` tools stay hidden from a pi agent that has an allowlist. Opening them widens what
such an agent can do, so it is left as its own decision.

### Test
`server/test/pi-engine.test.ts` checks that the allowlist names that one MCP tool and no other.

### Files
`server/src/pi-engine.ts`, `server/test/pi-engine.test.ts`
