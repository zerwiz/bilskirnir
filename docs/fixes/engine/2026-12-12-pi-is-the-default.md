## engine · 2026-12-12 — pi is the default engine for a new agent (plan 259 §15.7, step 3)

### Why
Plan 259 §15.7: pi becomes the default engine for new agents; an existing agent keeps Hermes until it is moved, with
one control per agent, and nothing of Hermes is removed.

### What changed
- **A new agent runs on pi** (`createBot`). The hall's first agent stays the machine's own Hermes gateway, and every
  agent made before keeps the engine it has. `BILSKIRNIR_DEFAULT_ENGINE=hermes` keeps new agents on Hermes.
- **One control per agent:** the Engine panel opens with *Run on pi* and *Run on Hermes*
  (`POST /api/bots/:id/engine/switch`). Both panels carry it; a move keeps the other engine's model and home.
- **A pi agent's tools are the hall's to set**, as a managed Hermes agent's are: a change resumes its pi with the new
  set on the next turn. A plain agent's pi starts with `--no-builtin-tools`; *terminal* is pi's `bash` alone.
- **A changed system prompt no longer restarts a running pi.** Step 1 resumed an idle pi when the hall's instructions
  changed; a connected-apps check that failed under load changed the text and restarted pi between two turns. The
  instructions are now read at pi's next start (a new conversation, the quiet stop, or a kill); only a change of tools
  restarts it.
- Two Hermes tests (`walls`, `ask-before-change`) now raise their hall with `BILSKIRNIR_DEFAULT_ENGINE=hermes`, as
  they judge a Hermes home.
- `docs/the-engines.md` describes both engines; the README says new agents run on pi.

### Proof
- `server/test/pi-default.test.ts`: the first agent is on Hermes, a new one on pi; a plain pi agent has no built-in
  tools, and *terminal* resumes its pi with `bash` alone and the conversation whole; a pi model survives a move to
  Hermes and back; `BILSKIRNIR_DEFAULT_ENGINE=hermes` keeps a new agent on Hermes.
- `walls`, `ask-before-change` and `pi-engine` tests pass with the change.
