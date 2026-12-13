## web · 2026-12-13 — an agent can read the fleet: the fleet_status tool, and one line in its standing context

### Why
The operator asked on a call how the fleet was going. The agent answered that nothing was running on its end and that it
had no recent notes about a fleet: it had no tool and no context that reads the machines.

### What changed
- **`fleet_status`**, a read-only tool (`server/src/fleet-status.ts`). It reads the Fleet board's own door
  (`room.sh board --json`) and answers in short lines: each machine up or silent with why, its load, memory and GPU,
  each task in hand with its agent, progress and what it waits for, and what is waiting on the user (unanswered cards in
  the hall, and claims whose "waiting for" names them). It tells, steers and starts nothing.
- It is offered to the text agent (MCP server `hq`) and to the voice agent on a call (`server/src/voice.ts`).
- **One fleet line** in both standing prompts: machines up, silent and holding, tasks in hand, things waiting. It is
  refreshed at most every five minutes (`BILSKIRNIR_FLEET_LINE_MS`) and carries no time, load or age, so a prompt
  changes only when the fleet does. Both prompts say to call the tool before ever answering "I don't know".
- Who may read is as on the Fleet board itself: any signed-in user of the hall.

### Test
`server/test/fleet-status.test.ts`: a hall with an invented fleet (one machine working, one holding, one silent). The
tool over MCP and over `/api/voice/tool` gives the same machine-by-machine answer, the door is only ever asked
`board --json`, and with no door the tool says why.

### Files
`server/src/fleet-status.ts`, `server/src/agent/tools.ts`, `server/src/agent/prompt.ts`, `server/src/voice.ts`,
`server/test/fleet-status.test.ts`
