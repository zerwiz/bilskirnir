## the Library · 2026-12-12 — who reads what, said and proven

### Why
Plan 259 §15.13: the operator sees every realm; anyone else sees only the places Gimlé's access list gives them, read
from the home, never a second list. The rule came with the Library itself; this makes it visible and proves its edges.

### What changed
`GET /api/library` now also names the realms a reader other than the operator is given. The page says, above the
shelves, what the reader sees and why: every shelf as the operator; the plans of the places Gimlé's access list gives
them; or, with no place, that no shelf of the house is open to them. The operator is known by the hall's
`LOCAL_OPERATOR` or by any `email…` address in the home's operator file. Both files are read on every request, so a
change to the access list is seen at once, and a list that cannot be read opens nothing (it fails closed) while the
operator reads on.

### Proof
- `server/test/library-access.test.ts`: the operator by the home's operator file (two addresses, any case); a guest by
  the access list (any case; the place matched to its realm folder without punctuation); a place with no realm opens
  nothing; a changed list is seen with no restart; a broken list opens nothing and the hall keeps answering.
- `tests/library-screens.mjs` signed in as an invented guest (`LIBRARY_AS`, the hall run with `DEV_LOGIN=1`): only the
  guest's realm on the shelves, search and Rooms cut to their places, at 1440 and 390 px, with no page error, AA
  contrast and 44 px targets.
- The whole server suite: 27 pass; `thinking-and-keeping.test.ts` fails now and then on this loaded machine (load
  average about 42), on `main` as well as here, and passes when run again.
