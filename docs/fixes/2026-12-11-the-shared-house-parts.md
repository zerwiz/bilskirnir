# 2026-12-11 — the shared house parts, and a gallery that shows each in every state

**Component** web (`web/src/components/house/`, `web/src/styles/house-parts.css`) · **Errand** design-steward (plan 259 §15.15)

## What was missing

Every screen of the central window (§15.10–§15.13) repeats the same pieces: a status, a panel that may be live or
down, a thread in a list, the two sidebars, a button that acts. There was no shared set, so each new view (the
Library, Send out) drew its own, with its own words for *down* and no busy state on its buttons.

## What changed

- `web/src/components/house/HouseParts.tsx`: `StatusChip`, `Panel` (live, cached with its age, down naming the road,
  not set naming the value, off by choice and never red), `ThreadRow`, `LeftSidebar` (Needs you *unknown* rather than
  0, a labelled search, a fold on a phone), `SideTabs` (a real tablist: arrow keys, Home, End), `ActButton`
  (verb-object, busy and done words, `aria-busy`, a status line), `EmptyState`, `LoadingState`, `ErrorState`.
  React only, no store or app import, so Hlidskjalf and Landviði can take the same file.
- `web/src/styles/house-parts.css`: the cloth's tokens only, mobile first, 44 px targets, the bronze focus ring.
- `web/src/components/house/HouseGallery.tsx`, mounted at `?gallery` (no hall data behind it).
- `web/index.html` now loads the cloth's three faces (Cormorant, Newsreader, IBM Plex Mono). The app's own type stays
  Bot HQ's system stack (`--font-stack`); only the parts and house screens use the faces.
- `tests/house-parts.sh`, run in CI.

## Proof

`bash tests/house-parts.sh`: all pass. The gallery in Chromium at 1440 and 390 px (`docs/img/house-parts-*.png`): no
page error, no sideways scroll, no control under 44 px; the kit's `axe_audit.mjs` 0 violations and
`measure_render.mjs` all 106 text elements AA; keyboard: the fold, the tabs (arrows, End), a button's busy, done and
failed words.
