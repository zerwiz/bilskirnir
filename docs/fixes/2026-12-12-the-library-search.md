## the Library · 2026-12-12 — search over everything the Library reads

### Why
Plan 259 §15.13: the Library is to be searched, over titles and text, across every shelf: thousands of files across
plans, docs, reports and the house's notes cannot be found by opening folders.

### What changed
`GET /api/library/search?q=` finds pages that hold every word of the question in their title, path or text. Titles
come first, then paths, then text; newest first within each; at most 60. Files are read where they lie (the disk's own
cache keeps a warm search near a tenth of a second over some 4,600 files on heimdall); nothing is copied or indexed to
disk. The walk of the shelves is kept for half a minute; a search that runs past four seconds stops and says how far it
got. It searches only what the reader may read. In the page, a search field over the shelves; its results stand in for
them, with the words marked, the shelf and path of each, and a line of text where the words were found.

### Proof
- `server/test/library.test.ts`: a title hit before a text hit, any case; the house's fix notes found; the key shelf,
  a file off the shelves and a file behind a link out never found; a member's search stays in their realm.
- `tests/library-screens.mjs` scenes *search* and *search-cleared* at 1440 and 390 px, no page error, AA contrast,
  44 px targets.
