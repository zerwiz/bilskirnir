# 2026-12-11 — no new colour, font or pixel font size outside the cloth's tokens

**Component** web, electron (`scripts/style-guard.py`) · **Errand** design-steward (plan 259 §15.15)

## What was missing

Plan 259 §15.15 asks every UI pull request to prove it writes no colour or font outside the tokens. Bilskirnir maps
its own variables onto the cloth in `web/src/styles/house.css`, but its other stylesheets and components still carry
hex values, `rgba()` literals and pixel sizes, and nothing stopped a new one.

## What changed

- `scripts/style-guard.py` (the same script Gimlé carries): reads `web/src`, `house`, `electron`, `public` for hex
  colours, literal `rgb()`/`rgba()`/`hsl()`, font families by name, and pixel font sizes (CSS and inline
  `fontFamily`/`fontSize`). The cloth (`web/src/house-design`), tests and symlinks are skipped; a line marked
  `style-guard: allow — <reason>` is skipped.
- `scripts/style-guard.baseline.tsv`: today's debt (494 findings in 18 files; most in the light-theme
  `web/src/styles/tokens.css` that `house.css` overrides). A file that gains a finding is refused; the debt only shrinks.
- `tests/style-guard.sh`, run in CI.

## Proof

`bash tests/style-guard.sh`: `8 passed, 0 failed`.
