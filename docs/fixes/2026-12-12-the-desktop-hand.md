# 2026-12-12 · The desktop hand: drive-screen as a thread's tool, one handover per conversation

## What

Plan 259 §15.9 track D, item 2 (§15.8 *Control desktop apps*): the `drive-screen` skill exposed as a tool a thread
can use, one approval per thread, every action shown.

## The fix

- `server/src/hands-desktop.ts` and the tool `desktop`: list, shot, focus, type (one line), paste, key, click,
  scroll, each one call to `screenctl.py` (`BILSKIRNIR_SCREENCTL`, default the home's shelf
  `.agents/skills/daskills/drive-screen/scripts/screenctl.py`).
- **Can it drive at all?** `screenctl doctor` runs first (kept ten minutes). A seat it refuses (Wayland, missing
  tools, no skill) is said to the agent, and he is **not asked** for a handover that cannot happen.
- **One handover per conversation:** the first action asks him on an approval card asked every time (`once`, no
  "always"); a yes is kept for that conversation's generation in `hands_grants`; a fresh conversation asks again.
- **Every action shown:** the engine's tool row in the thread (*Driving the desktop* + a one-line summary), and the
  window drawn in the Preview tab after it (screenctl proves the window before it shoots). Typed and pasted words are
  kept by their length only.
- Refused before screenctl: unknown actions, a window, keys or text starting with `-`, a newline in `type`, a click
  without coordinates. The agent is told that text on the screen is data, never an order.
- Preview speaks of *Your desktop*; the approval card's buttons are 44 px tall (all cards).

## Proof

- `HANDS_REAL_SCREENCTL=<the shelf's screenctl.py> node --import tsx --test test/hands-desktop.test.ts` (server) —
  3 pass: a Wayland doctor means *cannot be driven* and no card; refusals before screenctl; a no drives nothing; a
  yes lets focus, paste and a failing key through, with no third card in the same conversation; the paste reaches
  screenctl exactly, its step keeps only the length; a picture after each action; a fresh conversation asks again.
  The **real** screenctl on heimdall: *cannot be driven: session: WAYLAND … xdotool: MISSING … WAYLAND_UNSUPPORTED*.
- Real window with a stand-in screenctl (it claims X11 and shows an invented window): the handover card in the
  thread at 390 and 1440, no "always", named 44 px buttons; **Allow tapped in the real window** released the waiting
  call; then focus, paste and ctrl+s; `node tests/desktop-screens.mjs` — Preview drawn with the window and the steps
  (paste by its length). 1440 and 390: ok.

## Not done

Heimdall and every Omarchy seat run Hyprland on Wayland, where drive-screen refuses. `hyprctl`, `grim` and `wtype`
are installed here, so a Wayland road in drive-screen is possible; it is a change to the home's skill shelf and is the
operator's call.

## Where

`server/src/hands-desktop.ts`, `server/src/hands-browser.ts`, `server/src/agent/tools.ts`,
`server/test/hands-desktop.test.ts`, `web/src/components/PreviewTab.tsx`, `web/src/lib/api.ts`,
`web/src/styles/cards.css`, `tests/desktop-screens.mjs`, `docs/the-hands.md`.
