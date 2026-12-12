# 2026-12-12 · The browser hand: agent-browser as a thread's tool, the page in Preview

## What

Plan 259 §15.9 track D, item 1 (§15.8 *Control his real, logged-in browser*; §15.11 row 15; §15.10's Preview tab):
the `agent-browser` skill exposed as a tool a thread can use, each step shown in the thread and the page in the right
sidebar's Preview tab; loopback only; a logged-in profile only by his explicit word per site. The hall's agents had
only the browser on their own desk screen; the right sidebar had no Preview.

## The fix

- `server/src/hands-browser.ts` and the tool `browser` (`server/src/agent/tools.ts`): one action per call (open,
  snapshot, click, fill, type, press, scroll, back, forward, reload, read, close), each run as
  `agent-browser --session hall-<agent> --profile <hall data>/hands/<agent>/browser-profile --json …`. Only `http(s)`
  addresses; a target may not start with `-`; no eval, connect, dashboard, stream, cookies, state, upload or download
  is reachable. After each step the hall reads the address and title and keeps a picture
  (`hands/<agent>/browser/latest.png`) and the last 30 steps, and tells the window (`hands` event).
- **Signed in, per site, by his tap:** `signed_in: true` on open needs `BILSKIRNIR_BROWSER_SIGNED_IN_PROFILE`; then an
  approval card asked every time (`once`, no "always") for that host; a yes is kept in `hands_grants`; the signed-in
  browser is its own session; when it reaches a host he did not allow it is closed. `DELETE
  /api/hands/grants/:bot/browser-signed-in/:site` takes a site back.
- **Preview tab** (`web/src/components/PreviewTab.tsx`, `preview.css`): clean or signed-in, the address, the title,
  the picture, when it was drawn, the last step's failure in words, the steps newest first, the allowed sites each with
  *Take back <site>*. `GET /api/hands/preview`.
- The file door never shows the browser's own profile.

## Proof

- `HANDS_REAL_AGENT_BROWSER=<agent-browser> node --import tsx --test test/hands-browser.test.ts` (server) — 3 pass:
  `file:`, `javascript:`, `chrome:` and a bad address refused before the browser; a flag-like target refused; the
  clean session and profile per agent; snapshot refs; a failed click said; the preview's steps, address and picture;
  the profile hidden from Files; no dashboard, stream, connect or eval ever called. Signed in: *not set* said; a no
  opens nothing; a yes opens that site with his profile in its own session, a second open of the site asks nothing,
  a click that lands elsewhere closes it, and *Take back* removes the site. And the **real agent-browser 0.45.0**
  (headless, the system Chromium) opens a loopback page, reads `Row 10`, and its picture is served as a PNG.
- Real window: the hall driven through its MCP door with the real agent-browser (open, snapshot, click `@e3`,
  scroll) on a loopback page; `node tests/preview-screens.mjs <web>` — Preview drawn with the page, address and four
  steps; 44 px buttons; AA contrast; no sideways scroll; no page error. 1440 and 390: ok. Every port agent-browser
  and its Chromium opened was on 127.0.0.1 (`ss -ltnp`).
- agent-browser is **not installed** on heimdall; the proof used a copy in a scratch folder.

## Where

`server/src/hands-browser.ts`, `server/src/agent/tools.ts`, `server/src/routes-hands.ts`, `server/src/types.ts`,
`server/test/hands-browser.test.ts`, `web/src/components/PreviewTab.tsx`, `web/src/components/DetailsPanel.tsx`,
`web/src/store.ts`, `web/src/lib/api.ts`, `web/src/styles/preview.css`, `web/src/main.tsx`,
`tests/preview-screens.mjs`, `tests/visual-style.sh`, `docs/the-hands.md`.

## Review fixes (2026-12-12, the design steward's review)

- A Preview that cannot be read says *The page could not be shown: <the API's reason>.* instead of *The hall did not
  answer.*; `tests/preview-screens.mjs` makes the door fail on purpose and checks the words.
- `preview.css` uses the cloth's type steps, no pixel font size. Re-proven with the real agent-browser: both widths ok.
