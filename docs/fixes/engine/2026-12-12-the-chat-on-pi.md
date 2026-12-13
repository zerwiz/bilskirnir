## engine · 2026-12-12 — a bot's chat can run on pi (plan 259 §15.7, step 1)

### Why
Plan 259 §15.7: Bilskirnir's chat runs on pi, so every provider is reached through one engine, and Hermes becomes one
of the job lanes. Until now every bot was a Hermes agent: the machine's own gateway, or a gateway of its own.

### What changed
- **A third engine, `pi`** (`bots.engine = 'pi'`), beside `primary` and `managed`. `server/src/pi-engine.ts` keeps
  **one long-lived `pi --mode rpc` per conversation** (a bot and its generation). It starts on the conversation's first
  message, and stops after a quiet hour (`BILSKIRNIR_PI_IDLE_MS`, default 3,600,000). A new conversation closes the old
  one's pi, and so does the hall when it stops.
- **The conversation survives pi.** pi's session file is recorded (`pi_sessions`); a pi that was stopped, or killed,
  starts again with `--session <file>` on the next message, with the whole conversation.
- **The turn** (`server/src/agent/pi-turn.ts`) sends the message as a `prompt` and draws pi's events the way a Hermes
  turn is drawn: streamed text, the thinking caption, each `tool_execution_*` as a step (pi's `bash`, `read`, `write`,
  `edit`, `grep`, `find` and `ls` have plain labels), a retry as a caption, and a model error as a notice in the room.
  Stop works (`abort`). A yes/no an extension asks becomes the house's approval card.
- **Each pi agent has its own folder** (`PI_ENGINES_DIR`, default `data/pi/<botId>`): its `agent/` config folder links
  the machine's pi sign-ins and providers (`auth.json`, `models.json`, `models-store.json`), and keeps settings of its
  own, so a model chosen here never moves the seat's own default. Discovery is off (`-ne`): only pi's built-in MCP
  support is loaded, reaching the hall's own tools (`mcp.json` holds the `hq` server alone, mode 600). The agent's
  toolsets (plan 396 rank 1) choose pi's tools: no shell and no files for a plain agent.
- **pi's system prompt** carries the house soul and the hall's instructions; when they change, an idle pi is resumed
  with the new ones before the next turn.
- **The switch** `POST /api/bots/:id/engine/switch {to: 'pi' | 'hermes'}`. Nothing of the other engine is removed: a
  bot moved back to Hermes finds its gateway and home where they were. `GET /api/bots/:id/engine` says `engine`, and
  for pi whether its conversation's process runs, its pid, its memory, when it stops for quiet, and why it last stopped.
- pi is given a trimmed environment: the path, the home, and provider keys only; none of this server's secrets.

### Proof
- `server/test/pi-engine.test.ts` (a stand-in pi that speaks the protocol): the answer streams, the tool call is a
  step, one pi serves the conversation, a `SIGKILL`ed pi resumes on its session file with the conversation whole, a
  model error is a notice, the quiet stop frees the process, a new conversation closes the old pi, the move back to
  Hermes closes it, and a stopped hall leaves no pi behind.
- The same argv against the real pi 1.10.0 on `opencode-go/deepseek-v4.1-flash`: the tool ran, the answer came, 134 MB
  resident when idle.
