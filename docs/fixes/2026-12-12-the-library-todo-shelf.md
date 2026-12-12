## the Library · 2026-12-12 — the home's to-do ledger as a shelf

### Why
Plan 259 §15.16, with plan 396 rank 6 (one record): the home's to-do ledger is to be read in the Library, in place,
beside everything else the house keeps.

### What changed
A **To-do** shelf (operator only) reads `$YMIR_HOME/life/personal/me/todo.md` (his one list) and the voice ledger
`$YMIR_HOME/state/voice/todos.jsonl`, nothing else in their folders. Opening the list shows how many items the file
holds open and done, counted from its own check boxes, and then asks rank 6's own route (`/api/todos`) where the live
list is: when the board answers, it says how many cards are open and offers to open the board's list beside the
errands; when the board does not, it says so with the board's own reason and that the file is the list. The file is
never passed off as live, nor the live list copied. The list is found by search like any other page.

### Proof
- `server/test/library.test.ts`: the two files on the shelf, read in place; a file beside them and their folder
  refused; found by search; refused to a member.
- `tests/library-screens.mjs` scene *todo* at 1440 and 390 px: with a stand-in board (invented runtime) and on
  heimdall's real home, where the board refused (*no such place on the board*) and the page said the file is the list.
  No page error, AA contrast, 44 px targets.
