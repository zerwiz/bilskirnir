# 2026-12-12 — the house's faces are vendored with the cloth

**Component** web (`web/src/house-design/fonts.css`, `fonts/`, `web/src/main.tsx`) · **Errand** design-steward
(plan 259 §15.15)

## What was wrong

The web face loaded none of the cloth's faces. Anything set in Cormorant, Newsreader or IBM Plex Mono fell back to
Georgia and system mono, and there was no file to load them from on a loopback or offline seat.

## What changed

- `web/src/house-design/fonts.css` and `fonts/` (23 woff2 files and `OFL.txt`): vendored byte for byte from Ymir's
  `midgard/design-system/` (zerwiz/ymir#1065), listed with their sums in `VENDORED`, checked by `cloth-sync.sh`.
- `VENDORED` pins `ymir_ref` to that PR's commit (`7b5e9f88`), whose other cloth files equal `e69b3241`'s; after #1065
  merges, `cloth-sync.sh --update <main commit>` moves the pin onto main.
- `web/src/main.tsx` imports `@design/fonts.css` before `@design/tokens.css`.
- The app's own type is unchanged (Bot HQ's `--font-stack`); every place that asks for a house face now gets it.

## Proof

`bash tests/cloth-sync.sh`: 3 passed (53 files in step). In Chromium over Vite: Cormorant 600, Newsreader upright
and italic, IBM Plex Mono and Noto Sans Runic all `loaded`, each from `/src/house-design/fonts/…`, and no request
to Google. `vite build` emits the faces into `assets/` (Cormorant's four weights are one variable file, emitted once).
