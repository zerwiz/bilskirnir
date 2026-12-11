## the Library · 2026-12-12 — a plan opens with its status, its change log and its threads

### Why
Plan 259 §15.13 (and §15.5 row 14): a plan should open with where it stands, what changed last, and the threads and
pull requests that carry it, not as a bare file to scroll.

### What changed
`GET /api/library/plan?path=` answers for a plan on a realm's or a machine's plan shelf (not its README): its number,
title, status line (from front matter, a `Status:` line or a table cell), and its CHANGE LOG section. When the plane
answers (`BILSKIRNIR_PLANE_URL`, loopback only; the token read from `BILSKIRNIR_PLANE_TOKEN_FILE`; four seconds), it
adds the threads the plane finds for `plan <n>`, with their pull requests; the operator sees every one, anyone else
only the threads of their own place, never a house thread. `server/src/plane.ts` is the one road to the plane, written
to track B's contract. The page shows a plan at a glance above its text: the status, the newest three change-log
entries with a way to the whole log, and the threads. A plane that is not set says *the plane is not running yet*; a
plane that does not answer says so with its reason; a plan with no status or no log says that, drawn dashed.

### Proof
- `server/test/library.test.ts`: status and change log read; README and non-plans refused; the plane not set, live
  (with the token, through a stand-in), cut by place for a member, down, and an address off the loopback refused.
- Over the real home on heimdall, 610 of 671 plans yield a status line and 347 a change log.
- `tests/library-screens.mjs` scene *plan-page* at 1440 and 390 px against track B's stand-in plane
  (`desk/tests/rooms_fixture.py` in `zerwiz/gimle`), and over the real home with no plane: no page error, AA contrast,
  44 px targets.
