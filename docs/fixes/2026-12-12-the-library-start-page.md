## the Library · 2026-12-12 — a start page whose paths open in the Library

### Why
Plan 259 §15.13: the Library opens on the page that indexes what was found, and that page names its files by path.
Read as plain text, every path was a dead end.

### What changed
`POST /api/library/resolve` says where each path a page names leads: from the home's root, through `$YMIR_HOME`, from
the runtime's root, relative to the page, or shortened with a leading `…/` (only when exactly one file on the shelves
ends that way). It reads only, and leads only where the reader may already read. In a Markdown page, a path that leads
somewhere is drawn as a bronze link and opens in the Library; one that does not stays plain text; a pull request named
`owner/repo#n` opens on GitHub; a folder opens as its listing. The open page is kept in the address (`#library=<path>`),
so a page can be linked to and Back returns to the last one.

### Proof
- `server/test/library.test.ts`: every form of path resolves, a path off the shelves, outside the home or to the key
  shelf does not, and a member's links lead only into their realm.
- `tests/library-screens.mjs` scene *follows-a-link*: the start page's first link opens its file, at 1440 and 390 px,
  with no page error, AA contrast and 44 px targets.
