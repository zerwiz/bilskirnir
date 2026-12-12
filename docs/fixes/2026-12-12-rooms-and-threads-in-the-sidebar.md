## the sidebar · 2026-12-12 — Library, Rooms and Threads

### Why
Plan 259 §15.10: the left sidebar gains *Library* and, when the plane answers, *Rooms* and *Threads*. Until the plane
runs, those entries must say so, never stand empty.

### What changed
`server/src/routes-plane.ts`: `GET /api/plane/status`, `/api/plane/rooms` (with *Needs you*) and `/api/plane/threads`
(`?q=` is the plane's own search), read through track B's contract over `server/src/plane.ts`, read-only. A room,
need or thread with no place is the operator's alone; anyone else sees only those of their own places in Gimlé's access
list. The sidebar shows *Rooms* and *Threads* under *Library*; while the plane is not set each says *The plane is not
running yet*, and while it does not answer, *The plane is not answering* (asked every 30 s). The Rooms page shows
*Needs you* and each room's health in words (well, failing, stale, paused, switched off), its schedule, next run and
last proven success; the Threads page lists threads newest first with their purpose, verdict and pull request, and
searches them. The sidebar's entries are 44 px tall.

### Proof
- `server/test/plane.test.ts`: not set, live with the token, cut by place for a member (rooms, needs, threads),
  the plane's search passed through, and down.
- `tests/library-screens.mjs` scenes *rooms*, *threads* and the sidebar at 1440 and 390 px, with no plane (real and
  invented homes) and against track B's stand-in plane: no page error, AA contrast, 44 px targets (sidebar included).
