## ask before change · 2026-11-28 — a write through the house hands waits for your tap

### Why
The house toolbox's two-step confirm relied on the agent saying the user had agreed. In the hall nothing showed it,
and many writing tools had no confirm at all.

### What changed
- `house/hands_gate.py` stands between each agent and Rödd's toolbox. Listed reading tools pass. Everything else,
  including a tool the list does not know, becomes an approval card in that agent's room, asked every time.
- A model's `confirm=true` is dropped. After the tap, the toolbox's second step is taken once.
- With the hall unreachable, nothing is done and the agent is told why.
- `POST /mcp/<agent>/approval`, with the agent's own token, holds the request until the card is answered or expires.

### Not covered
The `ymir`, `well`, `skuld` and `bolthorn` tool doors are called by the engine directly and are not gated here. Nor are
the engine's own `terminal` and `file` toolsets (see `2026-11-28-walls.md`).

### Proof
`server/test/ask-before-change.test.ts`: a calendar write waits for the tap, against a stand-in toolbox.
