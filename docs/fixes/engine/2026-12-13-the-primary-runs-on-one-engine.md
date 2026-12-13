## engine · 2026-12-13 — the primary bot runs on one engine: what her panel shows is what answers her chat (plan 421 follow-up)

### Why
The primary bot had two Hermes gateways. setup.sh seats her in her own Hermes home (`data/engines/<agent>`), and
start.sh raises that home's gateway on the port its `.env` names (`API_SERVER_PORT`). But setup.sh wrote the hall's
`HERMES_URL` from its default port (8642), where the machine's own Hermes (`~/.hermes`) listens. On a machine where her
home's gateway ran on another port, the hall:

- read her home for the panel ("Now: <her model>") and wrote a chosen model there, and reloaded her home's gateway;
- but sent her chat, the panel's status and the model list to the gateway at `HERMES_URL`: the machine's own agent,
  with another soul, another model, and no browser pinned to her desk.

So the panel showed one engine and another answered. The second gateway is not a duplicate to remove: her own home
carries her soul, her house doors and her desk's browser, and the machine's `~/.hermes` serves its own messaging and is
never written, restarted or stopped by the hall. The duplicate was the road, not the gateway.

### What changed
- `server/src/env.ts`: the primary's gateway address is the one her own home runs (`API_SERVER_PORT` in
  `HERMES_HOME_PRIMARY/.env`). `HERMES_URL` counts only when the home names no port. A different `HERMES_URL` is named
  in the log at start.
- `setup.sh`: the managed `HERMES_URL` line is written from her home's port, and `--check` reports the `.env` stale when
  it names another port, so the next start (which runs setup when `--check` fails) rewrites it.
- `server/src/engine.ts`: reloading the primary after a model choice waits until her gateway answers again (up to a
  minute), and her panel reads "starting" meanwhile. Before, the save returned while the gateway was down and the panel
  was left on "The agent at … is not answering" until it was opened again.
- Nothing is removed and nothing is started anew: the machine's own Hermes keeps running for what else uses it; her
  home's gateway is the one start.sh already raised. Managed bots are untouched.

### Proof
- `server/test/primary-one-engine.test.ts`: on fenced ground, her home's gateway and a stand-in for the machine's (at
  `HERMES_URL`) both run. Her panel shows her home's model and asks her home's gateway; her message is answered by her
  home's gateway; choosing another model writes her home's config, reloads her home's gateway, the panel reads ready
  right after the save, and her next message answers on the new model; the machine's gateway is never asked and its
  config is untouched. It fails before the change (the panel asked the machine's gateway; with the old reload, the save
  returned before her gateway was back).
- `server/test/fixtures/hermes-stub.mjs`: the stand-in reports its config's model and answers a run with one line
  naming its home and model, so a test can see which engine answered.
- On a test hall (its own port, engines port base 41000, data under the temp folder) in a headless Chromium: the panel
  read "Now: home-model through llama.cpp / llama-swap (this computer)", ready; choosing chosen-model and Save wrote
  her home's config and the panel read "Now: chosen-model …", ready; her next message was answered "answered by the
  engine of nanna on chosen-model"; the stand-in at `HERMES_URL` got no request.

### After the merge
The live hall picks this up on its next deploy and start: setup rewrites `HERMES_URL` to her home's port, and her chat
moves from the machine's own Hermes to her own gateway. Her chat history in the hall stays; the engine-side session
history on the machine's own Hermes does not move with her.
