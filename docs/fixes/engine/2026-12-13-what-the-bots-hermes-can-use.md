## engine · 2026-12-13 — the bot's settings show what its Hermes can use (plan 421 part 4b)

### Why
Each bot's Hermes has its own MCP servers, toolsets and skills, but no page of the hall showed any of it.

### What changed
- `GET /api/bots/:id/capabilities` (`server/src/engine.ts` `engineCapabilities`, `server/src/hermes-settings.ts`
  `readCapabilities`): read-only, from the bot's own Hermes home, and from its gateway when that is up and its own.
  - **MCP servers**: name, on or off, a program or an HTTP door, connected or failing (the last word in the agent's log;
    a failure's reason with every address and anything key-like cut out), and the tool count (from the log or Hermes'
    own schema cache). No address, command, header or env value is sent.
  - **Toolsets**: the gateway's own list (on or off, how many tools each), else the config's names.
  - **Skills**: every `SKILL.md` under the home's skills folder and the config's external folders, by name and
    category; skills the config turns off are marked off. (The gateway's `/v1/skills` is used when it answers.)
  - For the primary, the gateway's answer is used only when the program at `HERMES_URL` runs from the same home;
    otherwise the panel says the agent answering there runs from another Hermes home.
- In the details panel, under "The engine", a section **"What it can use"** lists them
  (`web/src/components/EngineCapabilities.tsx`). Turning a server or a skill on or off per bot is not built yet.

### Proof
- `server/test/engine-ports-and-settings.test.ts`: a connected server with its tool count, a failing one with its
  reason, a program-run server, a toolset with its tools, a skill with its category; no address, token or env value in
  the answer. Fails before this change (the route did not exist).
- On a test hall with a real Hermes gateway: seven MCP servers connected with their tool counts, five toolsets on, 44
  skills, read from the running gateway and shown in the panel.
