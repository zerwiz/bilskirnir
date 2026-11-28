## conversations · 2026-11-28 — earlier conversations open again, and their words can be searched

### Why
*New conversation* kept the old rows, but only the newest could be read.

### What changed
`GET /api/conversations/:agent`, `…/search?q=` and `…/:generation`, for the agent's owner. *Past conversations* in the
chat's menu and the composer's plus lists them, searches what was said, and opens one read-only. A second hall merged in
with `scripts/hall-merge.py` shows here too.

### Proof
`server/test/conversations.test.ts`.
