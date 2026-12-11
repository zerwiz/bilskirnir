## the Library · 2026-12-12 — past conversations in the Library's search

### Why
Plan 259 §15.16, with plan 396 rank 7 (past conversations): earlier conversations could be opened and searched only
agent by agent, from each chat. The Library is the one place to find what the house knows, so it searches them too.

### What changed
`GET /api/library/search` also answers `conversations`: for each of the reader's own agents (never anyone else's),
the conversations that hold every word in one message, one hit per conversation with the message that holds them,
newest first, at most 30. It reads rank 7's rows in place (`conversationsHolding` in `server/src/conversations.ts`);
nothing is copied. In the page they follow the pages under *In past conversations*, and one opens in the Library
(`#library=conv:<agent>/<conversation>`) read-only through rank 7's own route: the words said, who said them and when,
how many steps and cards are left out, and *Keep this conversation as a file* through rank 7's export.

### Proof
- `server/test/library-conversations.test.ts`: one hit per conversation, newest first, every word in one message, the
  path opens through rank 7's route, and another reader's search never reaches the agent's words.
- `tests/library-screens.mjs` scene *conversation* at 1440 and 390 px (invented messages in the proof hall's own
  database): no page error, AA contrast, 44 px targets.
