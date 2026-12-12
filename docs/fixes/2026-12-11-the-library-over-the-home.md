## the Library · 2026-12-11 — the house's knowledge, read in place

### Why
Plan 259 §15.13: Bilskirnir is to be the central place, and its Library could only list the files bots made on their
own computer. The plans, the docs, the workers' reports, the decisions and the questions had no window here, and §15.14
named more the house has but no screen shows (fix notes, runbooks, features, retired branches, audits, the memory
ledger). Copying the home in would have made a second copy of private plans.

### What changed
`server/src/library.ts` and `GET /api/library`, `/api/library/list`, `/api/library/file`: shelves over the home and the
runtime, read in place with Skrymir's rules (hidden shelves, dot entries, 512 KB), a link followed before it is checked,
and access cut by the operator file and Gimlé's access list. A **Library** page (left sidebar) shows the shelves, opens
the start page first, renders Markdown in the house's faces, and keeps the bots' own files as their own shelf. The
page's stylesheet names colours and faces only through tokens. Read more: `docs/the-library.md`.

### Proof
- `server/test/library.test.ts` on an invented home: every shelf for the operator; links to a secret, out of the home
  and across shelves refused; `..` refused; no write road; a member sees only the realm the access list gives.
- `tests/no-raw-style.sh`: no hex colour, colour function or font name in the Library's files.
- `tests/library-screens.mjs`: Chromium over DevTools at 1440 and 390 px, no page or console error, 44 px targets,
  AA contrast on every piece of text.
