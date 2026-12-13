## engine · 2026-12-13 — the engine panel shows the bot's own Hermes settings, and a chosen model answers (plan 421 part 4)

### Why
The engine panel showed "Provider: None found" and "Now: none" for a bot whose Hermes ran on a model the catalog listed.
Reproduced in the installed hall's window over DevTools: the catalog (`GET /api/models`) held seven providers, but the
panel read the bot's model only from the hall's database, where it was empty. The provider chooser had nothing
selected, and its empty placeholder said "None found". The bot's own Hermes `config.yaml` was never read.
Choosing a local model then failed on the first message: "Unknown provider 'llama-swap'". The choice is written into
the bot's Hermes config with its address, but every turn also sent the catalog's provider name, which Hermes does not
know (it knows `opencode-go`, not `llama-swap` or a fleet rail).

### What changed
- `GET /api/bots/:id/engine` carries `hermes`: the model, provider, address and fallback read from the bot's own Hermes
  home (its engine folder, or `HERMES_HOME_PRIMARY`, `~/.hermes` by default, for the primary). An address is cut to
  scheme, host and path; a key, a password or a token never reaches the page (`server/src/hermes-settings.ts`).
- The panel says **"Now: <model> through <provider>"**, naming the catalog's provider for that address, and "If it
  fails, Hermes falls back to <model> through <provider>" when a fallback is set.
- The choosers start on the bot's Hermes model when the hall has no choice recorded. "None found" is said only when a
  tab really has no provider; when one tab (Local or Online) is empty, the panel shows the other. Save is dimmed when
  the choice is what already runs.
- A turn sends a provider name only when the bot's Hermes config names no address of its own
  (`server/src/agent/loop.ts`), so a model chosen from any provider in the catalog answers.
- Choosing still goes through `POST /api/bots/:id/model`: it writes the bot's Hermes config and reloads only that bot's
  gateway.

### Proof
- `server/test/engine-ports-and-settings.test.ts`: the panel's `hermes` carries the model, the provider address without
  its user, password or token, and the fallback; nothing secret is in the answer; a turn for a bot with a catalog-only
  provider name names no provider. Both fail before this change.
- On a test hall beside the live one (its own port, data and port base; a real Hermes gateway), in a headless Chromium:
  the bot showed "Now: deepseek-v4.1-flash through OpenCode Go" with that provider and model chosen; choosing
  llama-swap and a local model wrote the bot's Hermes config and restarted only its gateway; the first message failed
  with "Unknown provider 'llama-swap'" before the turn fix and was answered after it.
