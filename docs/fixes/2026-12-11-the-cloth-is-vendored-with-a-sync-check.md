# 2026-12-11 — the house cloth is vendored from Ymir with a sync check

**Component** web (`web/src/house-design/`) · **Errand** design-steward (plan 259 §15.15)

## What was missing

`web/src/house-design/` held copies of Ymir's `tokens.css`, `ember.js`, `ember.d.ts` and `ymir-mark.svg`, but nothing
said which Ymir commit they came from and nothing would notice an edit here or a change in Ymir. The rune icons were
not here at all.

## What changed

- `web/src/house-design/VENDORED`: the Ymir commit (`e69b3241`), the source folder (`midgard/design-system`), every
  file with its sha256, and the font link for the three faces.
- `web/src/house-design/cloth-sync.sh`: `--check`, `--behind main`, `--update <commit>`; the same script Gimlé carries.
- The 23 rune icons and `icons.md` added beside the four files already here. The four were already byte for byte
  Ymir's; they are unchanged.
- `tests/cloth-sync.sh`, run in CI after the data-home tests.

## Proof

`bash tests/cloth-sync.sh`: `3 passed, 0 failed` (in step; an edited copy refused; a missing file refused).
