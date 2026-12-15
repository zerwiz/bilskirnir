# The computer view: a real page, full screen, Take control that works, and Vár drives it through Rödd's core

**What was wrong** (the operator, on his phone, 2026-12-15, through Kvasir): the live view floated as a card with the chat
showing through; it could not be made full screen; Take control passed nothing and raised no keyboard; the header
buttons overlapped the close button; and Vár could not use the computer like a person does.

**What changed.**
- `web/src/components/ComputerViewer.tsx`, `web/src/styles/computer.css`: the view is an opaque, full-page layer that
  fits the visual viewport (the phone keyboard no longer covers it). The header wraps on a phone. *Full screen* (and a
  phone turned on its side) hides the header and fills the screen; one small floating bar carries the voice (state, mute,
  end), the keyboard, Take control / Hand back and the way out. The call keeps running. The chin says who has control.
- Take control: touches reach the screen through noVNC with `touch-action: none`; a keyboard field the phone can focus
  turns typing into key symbols (`web/src/lib/computer-keys.ts`), Backspace and Enter included, with an Esc/Tab/arrows
  row. A tap that lands in a text field raises the keyboard by itself: `GET /api/bots/:id/screen/editable` asks her
  browser (DevTools) whether a field has focus (`server/src/screen-focus.ts`).
- Vár drives the computer through the same core as Rödd's Skydive. `skydive-core/` is Rödd's `skydive/core/` byte for
  byte (`VENDORED` records Rödd's commit and sha256s; `scripts/skydive-core-sync.sh --check` is in the tests; never
  edit it here). `server/src/skydive-desk.ts` is the platform half for one desk screen (`wmctrl`, `xdotool`,
  ImageMagick through `docker exec`). Voice tools `skydive_mode`, `screen_look`, `screen_point`, `screen_do`,
  `screen_confirm`, `screen_stop`; the walls, the "do it" yes (one yes, one step; only his words or his click), the stop
  and the log are the core's. The hands stand still while he holds the screen (`server/src/control.ts`).
  The core gained launch, focus, url and open in Rödd's repository (the same commit set).
- Her drawing (box, arrow, label) is shown over the view; a yes/no bar appears for a risky step.

**Limits.** The desk publishes no accessibility tree, so a focused password field is caught only by window title and the
picture walls. The vision roads come from `skydive.json` (this app's config folder, else Rödd's), never from the repo.

**Tests.** `server/test/skydive-desk.test.ts`, `computer-keys.test.ts`, `screen-focus.test.ts`;
`tests/computer-screens.mjs` (real Chromium, touch, a real desk); `tests/android-computer.mjs` (the emulator, the app's
own WebView). `android/app/src/debug/AndroidManifest.xml` lets a debug build speak http to the emulator's host only.
