# 2026-12-12 · Draft blocks: he edits the draft; sending goes only through the letters gate

## What

Plan 259 §15.9 track D, item 4 (§15.11 row 13, two-way draft editing): a draft (a letter, a post) is shown as an
editable block; his edits go back to the agent as his words; sending goes only through the letters gate. The hall had
a draft card that only fixtures drew: read-only, with a Send button wired to an approval no server ever made.

## The fix

- **The tool `draft_letter`** (`server/src/agent/tools.ts`): the agent shows a draft as a block and its turn ends.
  The card is marked `house: true`; the old Composio-shaped draft card is left as it was.
- **The block** (`HouseDraftCard` in `web/src/components/cards/Cards.tsx`, `web/src/styles/draft.css`): To (or For),
  Subject for an email, and the words, all editable while it is open. *Send my edits to <agent>* wakes only after an
  edit. *Hand to the letters gate for my yes* is offered for an email only. *Close the draft unsent*.
- **The routes** (`server/src/routes-hands.ts`, `/api/hands/drafts/:bot/:seq/{edit,hand,discard}`):
  - *edit* keeps his text on the block, puts his words in the thread as his message, and gives them to the agent as
    `<edited_draft>` that replaces its own;
  - *hand* checks one address, a subject and words, then calls Ymir's `bin/business/desk.sh letter hand <file>
    bilskirnir` from the pin (zerwiz/ymir#1071). Handed once; a second hand is refused (409). A gate that does not take
    it leaves the block open and shows why (*Not handed: …*).
- The hall never sends a letter.

## Proof

- `node --import tsx --test test/hands-drafts.test.ts` (server) — 3 pass: a post is shown, edited and never handed;
  an email with no address is refused before the gate, then handed with his edits exactly once, the gate receiving
  exactly `To/Subject/words`; a refusing gate leaves the draft open with the reason.
- The real gate from zerwiz/ymir#1071 with a throwaway home: `letters handed 20261212-013157-hi — letters.mode is off,
  so nothing is written to Gmail until it is ask`, the draft on the desk's outbox.
- `node tests/draft-screens.mjs 'http://127.0.0.1:<web>/?fixtures=idle'` — real Chromium at 1440 and 390 px: four
  blocks; *Send my edits* asleep until an edit; the gate's button only on an email; the handed and refused blocks say
  so; named controls, 44 px targets, AA contrast, no sideways scroll, no page error. Both widths: ok.

## Where

`server/src/agent/tools.ts`, `server/src/types.ts`, `server/src/routes-hands.ts`, `server/src/index.ts`,
`server/test/hands-drafts.test.ts`, `web/src/components/cards/Cards.tsx`, `web/src/lib/api.ts`,
`web/src/styles/draft.css`, `web/src/main.tsx`, `web/src/dev/fixtures.ts`, `tests/draft-screens.mjs`,
`tests/visual-style.sh`, `docs/the-hands.md`.

## Review fixes (2026-12-12, the design steward's review)

- The block's closing line no longer says *Sent.* for a status it does not know: the hall never sends. A draft the
  letters gate reports as sent reads *Sent by the letters gate.*; any other status reads *Status: <status>*.
- `draft.css` uses the cloth's type steps (`--ymir-s-mono-s`, `--ymir-s-caption`, `--ymir-s-mono-m`), no pixel font
  size; `tests/visual-style.sh` checks it. `tests/draft-screens.mjs`: both widths ok.
