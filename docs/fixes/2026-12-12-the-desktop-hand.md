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

## Review fixes (2026-12-12, the design steward's review)

**Must-fix: a way to take the desktop back.** Once handed over, nothing in the window ended it.

- `DELETE /api/hands/grants/:bot/desktop` ends the handover for the current conversation and answers *The desktop is
  yours again.* (or *The desktop is already yours.*); the agent's next desktop action asks again.
- **Preview tab:** while the agent holds the desktop, a *Take back my desktop* button (44 px, the blood border, bone
  words) stays on top of the tab, and the lock reads *Driving your desktop*. Pressed, the tab says *The desktop is
  yours again.* and the lock *Your desktop*.
- **The thread:** the allowed handover card keeps the same *Take back my desktop* button.
- **Not set:** on a seat screenctl refuses, the Preview tab says *Desktop control is not set up on this machine:
  screenctl doctor refuses on this session: Wayland.*, read from the doctor already asked (opening the tab never
  captures the screen).

Proof: `test/hands-desktop.test.ts` — held is reported, taking back says so, a second take-back says it is already
his, the next action brings a new card; the not-set reason is *Wayland*, read without asking the doctor again.
`tests/desktop-screens.mjs` in a real Chromium: *Driving your desktop* and a 44 px *Take back my desktop* at 1440
and 390, the card's button at 1440, the tap at 390 giving *The desktop is yours again.* and *Your desktop*; and, with
the real screenctl on heimdall, the not-set line at both widths.
