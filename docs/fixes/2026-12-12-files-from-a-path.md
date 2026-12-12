# 2026-12-12 · Files and pictures from a path, opened in the Files tab

## What

Plan 259 §15.9 track D, item 6 (§15.11 row 12, §15.10's Files tab): images and files shown inline from a path, and
opened in the right sidebar's Files tab, read through Skrymir. A path in a reply was plain text, and the right
sidebar had no Files tab.

## The fix

- **Server** (`server/src/routes-hands.ts`): `GET /api/hands/file?bot=&path=` says what a path is (text, Markdown,
  picture, binary) or why it is not shown; `GET /api/hands/file/raw` gives a picture's bytes (or a download) with
  `nosniff` and a sandboxing policy, so an SVG opened alone runs nothing. Three places only:
  - the agent's shelf (`/root/grokbot/files/<agent>/`), with links followed before the real path is checked, on the
    hall's own disk or on the agent's computer, as the shelf's own download does;
  - the home through **Skrymir** (`BILSKIRNIR_SKRYMIR_URL`, default Hlidskjalf on `127.0.0.1:3889`, `/api/file`);
    the hall first refuses a link that leads out of the home, which Skrymir does not check; the raw door never reads
    the home;
  - the hands' pictures (`<hall data>/hands/<agent>/`), where the browser and screen hands will keep what they see.
- **Web**: `Markdown.tsx` draws `![…](/path.png)` small from that door (a tap opens Files) and turns a link to a path
  into a button that opens Files. `FilesTab.tsx` shows text with line numbers, Markdown set, a picture drawn, and
  each refused, missing or down state in words. The sidebar's tab is kept in the store (`detailsTab`, `filePath`,
  `openFile()`), and its tab buttons answer a 44 px touch.

## Proof

- `node --import tsx --test test/hands-files.test.ts` (server) — 2 pass: a home document read by a stand-in Skrymir,
  asked by its path in the home; a link out of the home refused before Skrymir is asked; `/etc/passwd`, `..`, a
  relative path and another agent's shelf refused; a hands' picture served as `image/png` with the sandbox policy;
  a text file read; the raw door refuses the home and outside paths; a Skrymir that does not answer is *down*, by
  its address.
- `node tests/files-screens.mjs '<web>/?fixtures=idle&root=<hall data>'` — real Chromium at 1440 and 390 px over an
  invented home and a stand-in Skrymir: the picture drawn inline; tapping it opens Files with the picture; the home
  document set as Markdown and marked *read by Skrymir*; the text file with line numbers; `/etc/passwd` *Not shown*;
  AA contrast in the tab; no sideways scroll; no page error. Both widths: ok.

## Where

`server/src/routes-hands.ts`, `server/test/hands-files.test.ts`, `web/src/components/FilesTab.tsx`,
`web/src/components/Markdown.tsx`, `web/src/components/DetailsPanel.tsx`, `web/src/store.ts`, `web/src/lib/api.ts`,
`web/src/styles/files.css`, `web/src/main.tsx`, `web/src/dev/fixtures.ts`, `tests/files-screens.mjs`,
`tests/visual-style.sh`, `docs/the-hands.md`.

## Review fixes (2026-12-12, the design steward's review)

- A failed read no longer says only *The hall did not answer.*: it says *The file could not be read: <the API's
  reason>. Open it again from the reply.* (a dropped request names `/api/hands/file`). `tests/files-screens.mjs` now
  makes the file door fail on purpose and checks those words (picture: `docs/img/hands/files-390-down.png`).
- `files.css` uses the cloth's type steps (`600 --ymir-s-mono-l` head, `--ymir-s-mono-s`, `--ymir-s-caption`), no
  pixel font size. Both widths ok.
