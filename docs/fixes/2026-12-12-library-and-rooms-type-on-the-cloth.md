# 2026-12-12 — the Library, Rooms and the sign-in note set their type from the cloth's steps

**Component** web (`web/src/styles/library.css`, `plane.css`, `signin-note.css`, `scripts/style-guard.baseline.tsv`)
· **Errand** design-steward (plan 259 §15.15)

## What was wrong

The guard's baseline carried 16 pixel font sizes from the PRs written before it: 13 in `library.css`, 2 in `plane.css`
and 1 in `signin-note.css`.

## What changed

- Each title, section head and note now uses `font: [weight] var(--ymir-s-*) var(--ymir-font-*)`, the cloth's type
  steps:
  - the view titles (22 px), the Rooms section head (19 px) and the shelf heads (17 px) → `--ymir-s-mono-l` (18/24);
  - the plan status (17 px) → `--ymir-s-mono-l`;
  - the hit titles, plan head, hits head and sign-in note (15–16 px) → `--ymir-s-body` (15/22).
- The prose of a read page sits on `--ymir-s-body`. Its headings scale from that step in `em`, so the document keeps
  its order: h1 1.9em (28.5 px), h2 1.45em, h3 1.2em. The page title is 1.7em of the body step, and 1.45em on a phone.
  The cloth has no title step between 18 px and its display step, which is the case for one in Ymir's `tokens.css`.
- `scripts/style-guard.baseline.tsv` is lowered: 510 → 494 findings, with the three rows gone.

## Proof

`bash tests/style-guard.sh` (8 passed), `tests/no-raw-style.sh`, `tests/visual-style.sh`, `tests/house-parts.sh` and
`tests/cloth-sync.sh` all pass. A static harness of every changed class, with the vendored faces and tokens, rendered
before and after in Chromium: every size within 1–4 px of where it was, and the heading order kept
(`docs/img/type-steps-before-after.png`).

## Same day: the view titles keep their size

Ymir gained a title step, `--ymir-s-title` (22 / 28; zerwiz/ymir#1085). `web/src/house-design/` is updated to that
commit (`cloth-sync.sh --update be4576280`), which also brings Ymir's text-safe tokens. `.library__title` and
`.plane__title` read `--ymir-s-title` and render at 22 px again (the first commit had them at 18). After #1085 merges,
the pin moves to Ymir's main.
