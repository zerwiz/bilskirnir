# 2026-12-12 · Inline visuals: a chart or a small view, drawn in the thread

## What

Plan 259 §15.9 track D, item 3 (§15.8 *Inline visuals in replies*): a reply may carry a chart or a small HTML or
Markdown view, drawn in a sandboxed frame in the thread, on the cloth. Until now a fenced block was always shown as
code.

## The fix

- `web/src/components/Visual.tsx` draws ` ```chart `, ` ```html `, ` ```svg ` and ` ```view ` blocks;
  `Markdown.tsx` hands them over and leaves every other block as code.
- **The frame:** `sandbox="allow-scripts"` without `allow-same-origin` (an opaque origin), and a policy inside it
  that allows no connection, no outside image or font, no form, no base. The frame posts only its height; the hall
  takes it only from that frame.
- **The chart** is drawn by the hall from JSON, at the frame's real width so its words keep their size on a phone:
  one axis, a quiet grid, thin bars or 2 px lines, each series named at its end and in a legend, dashes as a second
  mark, a hover note per mark, and the numbers as a table. At most three series; more is refused with a reason.
- **The cloth:** the frame carries the cloth's tokens; `visual.css` and the frame's style write no colour and no font
  (`tests/visual-style.sh`, in CI). The palette check of the house's three marks (bronze, blood, steel) passes the
  colour-blind and normal-vision separation, and fails only the lightness band and the steel's low chroma, which are
  the cloth's own; that is why every series also carries its name and its dash.
- The agent is told about the blocks in its instructions (`server/src/agent/prompt.ts`).

## Proof

`node tests/visual-screens.mjs 'http://127.0.0.1:<web>/?fixtures=idle'` — a real Chromium at 1440 and 390 px:
five visuals drawn, three frames, each sandboxed `allow-scripts` only and grown to its page; inside each frame the
hall's document cannot be read and a fetch to the hall's API is refused by the frame's policy; the HTML view's script
ran; the broken chart says *not valid JSON* and shows its source; no page error, no sideways scroll, AA contrast on
the visuals' text, 44 px buttons. Both widths: ok. `tests/visual-style.sh`: ok.

## Where

`web/src/components/Visual.tsx`, `web/src/components/Markdown.tsx`, `web/src/styles/visual.css`,
`web/src/dev/fixtures.ts`, `server/src/agent/prompt.ts`, `tests/visual-screens.mjs`, `tests/visual-style.sh`,
`docs/the-hands.md`.

## Review fixes (2026-12-12, the design steward's review)

- **Series order:** the cloth's order of `docs/design.md` §5.3 — bronze, then steel (`--ymir-violet-1`), then bone
  (`--ymir-text-2`). Blood (`--ymir-danger`) is no longer a series colour; it reads as failure, and is kept for a
  series that really is bad. Bronze and steel are close in lightness, so the dash on series 2 and 3, the name at each
  series' end and *The numbers* stay, by design.
- **Type steps, not pixels:** the kind label and chart text use `--ymir-s-mono-s` (12/16; the chart's 11 px labels
  were below the cloth's smallest step), the toggle, error and frame code `--ymir-s-caption`. The unused frame title
  style is gone. `tests/visual-style.sh` now refuses a pixel `font-size` in the files it checks.
- **A race the new pictures caught:** at 390 px a frame sometimes reported a near-zero height before its first
  layout and stayed 48 px tall. The frame now measures html and body, again after load and the next frame, and the
  hall ignores a height under 24 px. `tests/visual-screens.mjs` three times in a row: both widths ok.
