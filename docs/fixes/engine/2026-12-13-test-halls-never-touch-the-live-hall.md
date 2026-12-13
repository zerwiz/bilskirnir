## engine · 2026-12-13 — a test hall never touches the live hall's gateways (plan 421 part 3)

### Why
A worker's test hall (its Hermes homes in a temp folder) started three gateways on 127.0.0.1:8650-8652, the live hall's
ports for three bots. The live hall then sent one bot's messages to the stranger on its port, which refused them with
"Invalid gateway API key (API_SERVER_KEY)". After the strangers were killed by hand, the bot still showed "Port 8651 is
taken by something else." for good: a failed start was never tried again.

### What changed
- **A test hall counts its ports from a base of its own.** `ENGINE_PORT_BASE` always wins. Without it, a hall whose
  database or engines folder lies in a temp folder, or that runs with `NODE_ENV=test` or `BILSKIRNIR_TEST_HALL=1`, counts
  from 39000-54980 (chosen by its engines folder), never from 8650 (`server/src/env.ts`: `isTestHall`,
  `enginePortBaseFor`). A new bot's port also skips any port something already listens on.
- **The hall talks only to the bot's own gateway** (`server/src/engine-port.ts`). Before adopting a gateway, sending a
  turn, or reading its status, the hall finds the process listening on the bot's port (`/proc/net/tcp`, then the
  process holding that socket) and checks that its `HERMES_HOME` is the bot's engine folder. Where `/proc` is missing,
  the gateway must take the bot's own key.
- **A stranger on the port is never spoken to and never stopped.** The bot moves to the next free port, its home's
  `.env` is written with it, its gateway starts there, and the engine panel says so: "Port 8651 is held by another
  program (pid N), so News moved to port 8653."
- **A failed start is tried again** once it is half a minute old, instead of being shown forever.
- **A test hall cleans up after itself.** On SIGTERM/SIGINT it stops every process started with a `HERMES_HOME` under its
  engines folder (gateways and their MCP children); the live hall leaves its gateways running, as before. The test
  harness (`server/test/hall-under-test.ts`) reaps every gateway on its ground when a hall stops and when the test
  process exits, even after a failure.

### Proof
- `server/test/engine-ports-and-settings.test.ts`, with a stand-in Hermes (`server/test/fixtures/hermes-stub.mjs`):
  the port base of a test hall and of the live hall; a bot's gateway stopped and a stranger started on its port; the
  next message reaches the bot's own gateway on a new port, the stranger gets no request at all and stays alive, the
  panel names the move; after the hall stops no process with a home on the ground is left. Before this change the test
  fails ("timed out waiting for the bot on a free port").
- A test hall beside the live one, with a real Hermes gateway on its own port base: the stale failure was retried and
  the gateway adopted as the bot's own; stopping the hall left no gateway or MCP child behind.
