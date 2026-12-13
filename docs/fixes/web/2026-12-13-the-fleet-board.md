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
- `web/src/configStore.ts`: the hall's own first pick of an agent on load no longer closes a page opened by its address
  (it closed `#fleet`, and would close `#library=` the same way). A pick by the operator still goes back to the chat.

### Test
`node tests/fleet-board-screens.mjs <hall url> <out>` against a test hall whose Ymir doors read an invented fleet
(`YMIR_ROOM_FIXTURE`, `TELL_ALL_PANES_FIXTURE`, a throwaway `YMIR_HOME`): 34 checks at 1440 and 390 px all held. The
page opens from `#fleet`; every machine has a card; a holding machine names its reasons and a silent one is named; the
agents open; the work shows progress and a finished task its PR; a pause previews whom it reaches and waits for a
second tap; Cancel sends nothing; no sideways scroll, every control named and at least 44 px, no page error. The proof
refuses any request that is not a dry run. `npm run typecheck` is clean and `tests/no-raw-style.sh` passes on the new
files. The same page was also read against the real fleet on loopback: four machines measured over their roads.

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
- `tests/fleet-board-screens.mjs`, `docs/img/fleet-board/*.jpg`
