## the Library and the house page · 2026-12-12 — more of what the house has, shown where it lives

### Why
Plan 259 §15.14 named eleven things the house has that no screen shows, and gave them to track F, each read in place,
never copied. The file-based ones (fix notes, runbooks, features, retired branches, council audits, the memory ledger)
came with the Library's first shelves. This adds the canary and Gróa's faults to the shelves, and the heavy lanes and
the model catalogue to *The house*.

### What changed
- Two shelves (operator only): **Canary** (`$YMIR_HOME/state/canary`: the last run, the history, the open break) and
  **Gróa's faults** (`$YMIR_HOME/state/groa/faults`).
- *The house* page reads two more doors when asked, never keeping a copy: the **heavy lanes** (`bin/heavy-slot.sh
  status`: how many lanes this machine carries, where that number comes from, who holds each and for how long; the lock
  paths stay on the server) and the **model catalogue** (`bin/model/catalog.sh --providers`: each provider this
  machine reaches and how many models it serves). A door that is missing or silent is named with its reason.
- The page's refresh button reads *Read the house again* and is a 44 px target, as is its drawer button.

### Not yet shown (each needs a door this hall cannot read from a file)
- The session scanner's scores (plan 368): they live in the heart's database behind `ymir sessions serve`.
- Gróa's update loop and the last flip: today a unit and an errand status, with no read-only door that answers.

### Proof
- `server/test/house-live.test.ts`: lanes and providers read from stand-in doors, lock paths kept back; with no door,
  each says which one is missing. `server/test/library.test.ts`: the two new shelves, empty and said so.
- `tests/library-screens.mjs` scene *the-house* at 1440 and 390 px, on the invented runtime's stand-in doors and on
  heimdall's real ones: no page error, AA contrast, 44 px targets.
