## send out · 2026-11-28 — a figure of the house is sent out by name, behind a tap

### Why
The hall could chat with its own agents but could not send a worker of the house on a task.

### What changed
- **The house** page has a *Send out* panel: figure, project, task. The roster and projects come from Ymir's door
  `bin/agents/figures.sh --json`; the hall keeps no copy.
- Agents have a `send_out(figure, task, project)` tool for the same road.
- Every order is an approval card showing the figure, project and task. It is asked every time: there is no
  *Always allow*. On *Allow* the hall runs `bin/agents/eindri-start.sh` (arguments, never a shell) and puts the
  road's record into the room. The hall never spawns on its own.

### Not yet
Live cards for a running errand, bringing its result back, and the voice call's tool.

### Proof
`server/test/send-out.test.ts`, with stand-in doors: nothing starts before the tap, a refusal starts nothing, the road
gets exactly the checked order, and no standing permission is stored. No real worker was started.
