## engine · 2026-12-12 — the panel's choice cards are a real radio group; the chip says when the catalogue is down

### Why
The design steward's review of #37–#39 (plan 259 §15.15): the *Where it thinks* cards claimed `role=radiogroup` but
every card was its own tab stop and the arrow keys did nothing; *Catalogue down* read at 4.27:1 on the panel, under
AA's 4.5:1; the conversation's model chip swallowed a failed catalogue (`.catch(() => {})`), so a down catalogue looked
like "no other models"; and the chip was 26 px tall in the message box on a phone.

### What changed
- `web/src/components/RadioCards.tsx`: the WAI-ARIA radio group pattern — one tab stop (the chosen card), the arrow
  keys, Home and End move the choice, a click chooses. Both *Where it thinks* groups use it: the pi panel's and the
  Hermes panel's, which had the same fault.
- *Catalogue down* now follows the cloth's way with a wound (as the preview and files tabs do): the words in bone
  (`--ymir-text-0`), the danger as a `--ymir-danger` mark beside them. `--ymir-danger` as text is 4.26:1 on the
  panel, under AA. The Engine panel's older error line (`.engine__error`, a Hermes agent's) had the same 4.26:1 and
  is mended the same way.
- The chip asks the catalogue again after a minute, and a failed ask is a catalogue that is *down*: the chip then says
  "catalogue down" (or "not set") beside it, names it in its label and title, and its list says no other model can be
  chosen. Its text is `--color-text-secondary` (was tertiary).
- On a phone the chip is 44 px tall, the cloth's target size, and the message box's controls take a row of their own under the words when the chip is there (at 390 px the chip had squeezed the text box to one word a line); its list opens from the left edge there, so it
  stays on the screen.

### Proof
Typecheck and `tests/style-guard.sh` clean; the axe and contrast counts are in the PR body (#39 carries the run).
