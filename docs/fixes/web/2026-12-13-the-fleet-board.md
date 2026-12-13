## web · 2026-12-13 — the Fleet board: every machine's room, every agent's work, and one line to every agent

### Why
The operator, 2026-12-13: *"We need fleet control, so we don't kill any computer because we have too many workers. If a
computer gets overloaded we need to chill it down."* and *"We need to build so the agents in the fleet look at a status
board in Bilskirnir and report their work so others know. And also how much room there is on the computer."*
(Ymir plan 419 parts 7 and 8.) Nothing in the hall showed a machine's room, the claims ledger or a way to reach every
agent at once.

### What changed
- **A new page, Fleet board** (`web/src/components/config/FleetBoardView.tsx`, `web/src/styles/fleet.css`). Its own
  address, `#fleet`, so it can be kept on a phone. One sidebar entry. The House page is not touched.
  - **Room on each machine**: a card per fleet machine with workers against its budget, CPU load, heat, memory free,
    swap, each GPU and the disk, each as a bar. A machine the governor holds is drawn red with every reason. A machine
    that did not answer is named, never hidden. Its agents open in a list (Cloudroom, Ymir, other), each with the task
    it claimed or "no task on the board".
  - **Work on the board**: every claim with its task, machine, agent, repository, progress (words and a bar), what it
    waits for and its PR. Filters: in hand, gone quiet (no heartbeat for 2 h), done today, all. Claims quiet for over a
    day are counted, not listed.
  - **Talk to every agent**: Report, Pause, Resume, Stop or the operator's own line, to every agent or every agent on
    one machine (also one tap from each machine's card). A preview says whom it reaches and whom it cannot, and nothing
    is sent until the second tap. The result lists every agent: sent, handed, failed or not sent, with the reason.
- **The server** (`server/src/fleet-board.ts`, `server/src/routes-fleet-board.ts`): `GET /api/fleet-board` runs Ymir's
  `bin/fleet/room.sh board --json`; `POST /api/fleet-board/tell` runs `bin/fleet/tell-all.sh` (a dry run for the
  preview). Only the operator may tell, because the line is stamped as his own word ("the Allfather, by a tap on
  Bilskirnir's Fleet board"). The verb, the machine name and the line are checked before anything is passed on. The hall
  adds no road of its own, and no machine name is written in it.
- **A forged order is refused.** `POST /api/fleet-board/tell` takes only `Content-Type: application/json` (415
  otherwise), and an `Origin` header, when sent, must be the address the request came to or the hall's
  `BILSKIRNIR_PUBLIC_URL` (403 otherwise). Without this, a page on another loopback port (the "same site" to the
  `SameSite=Lax` cookie) could send a `text/plain` POST that the browser does not preflight and stop or pause every
  agent under the operator's stamp.
  - **The same class predates this change and is not mended here:** the hall's other `POST` routes behind the session
    cookie check neither the Content-Type nor the Origin. `c.req.json()` reads a `text/plain` body, and a route that
    takes no body needs none. `PUT`, `PATCH` and `DELETE` are preflighted by the browser, so they are not reached this
    way. It wants one middleware for the whole hall.
- `web/src/configStore.ts`: the hall's own first pick of an agent on load no longer closes a page opened by its address
  (it closed `#fleet`, and would close `#library=` the same way). A pick by the operator still goes back to the chat.

### Test
**The server:** `cd server && node --import tsx --test test/fleet-board.test.ts`. A fenced hall: 401 without a
session, 403 for a signed-in person who is not the operator, 415 and 403 for a forged order, 400 for a bad verb,
machine or line, 502 and 503 while the runtime has no fleet door, and a stand-in door that proves no refused order
ever reached it.

**The screens,** from the repository root after `npm ci` and `npm run build -w web`. `YMIR_DOORS` names a Ymir checkout
or release that has `bin/fleet/room.sh` and `bin/fleet/tell-all.sh` (zerwiz/ymir#1149 until it lands).

```sh
npm i --no-save playwright
node tests/fleet-board-fixture.mjs /tmp/fleet-proof
(cd server && . /tmp/fleet-proof/hall.env && PORT=8799 YMIR_RUNTIME_DIR="$YMIR_DOORS" node --import tsx src/index.ts) &
node tests/fleet-board-screens.mjs http://127.0.0.1:8799 /tmp/fleet-proof/out
kill %1
```

The fixture is an invented home (fleet registry, operator, claims), each machine's measurement
(`YMIR_ROOM_FIXTURE`) and each machine's panes (`TELL_ALL_PANES_FIXTURE`): no ssh is made and no agent is told
anything. 34 checks at 1440 and 390 px all held. The page opens from `#fleet`; every machine has a card; a holding
machine names its reasons and a silent one is named; the agents open; the work shows progress and a finished task its
PR; a pause previews whom it reaches and waits for a second tap; Cancel sends nothing; no sideways scroll, every
control named and at least 44 px, no page error. The proof refuses any request that is not a dry run, and stops at
once with the reason when the hall's runtime has no fleet door. `npm run typecheck` is clean and
`tests/no-raw-style.sh` passes on the new files. The same page was also read against the real fleet on loopback: four
machines measured over their roads.

Needs Ymir's `bin/fleet/room.sh` and `bin/fleet/tell-all.sh` in the hall machine's runtime (zerwiz/ymir, the same
plan). Until a release carries them the page says the door is not there yet.

![The machines, 1440 px](../../img/fleet-board/machines-wide.jpg)
![The machines, 390 px](../../img/fleet-board/machines-phone.jpg)
![The work, 390 px](../../img/fleet-board/work-phone.jpg)
![A pause previewed, 390 px](../../img/fleet-board/pause-preview-phone.jpg)

### Files
- `server/src/fleet-board.ts`, `server/src/routes-fleet-board.ts`, `server/src/index.ts`
- `web/src/components/config/FleetBoardView.tsx`, `web/src/styles/fleet.css`, `web/src/lib/configApi.ts`,
  `web/src/App.tsx`, `web/src/components/Sidebar.tsx`, `web/src/configStore.ts`
- `server/test/fleet-board.test.ts`
- `tests/fleet-board-screens.mjs`, `tests/fleet-board-fixture.mjs`, `docs/img/fleet-board/*.jpg`
