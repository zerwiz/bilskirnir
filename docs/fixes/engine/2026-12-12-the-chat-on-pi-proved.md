## engine · 2026-12-12 — the chat on pi, proved live (plan 259 §15.7, step 4)

### Why
Plan 259 §15.7 asks for a real conversation on pi with two providers, at 1440 and 390 px in a real browser; a killed pi
that resumes the conversation; and an idle chat within 300 MB, freed after the quiet hour.

### What changed
Two faults the live run found, mended here:
- **The composer at 390 px**: the conversation's model chip squeezed the text box to one word per line. On a phone
  the composer's controls now take a row of their own under the words, only when the model chip is there.
- **pi's state line** was clipped ("stops in 2 min if"); it now reads "quiet stop in 2 min" and wraps.

### Proof
A hall raised from this branch on its own database and port, with the machine's own Hermes never touched (its address
pointed at nothing), pi 1.10.0 as installed, the live catalogue (6 providers), driven in Chromium through Playwright:
- A new agent came up on **pi**. As a plain agent its pi had no shell, and it said so. With *terminal* given, the
  conversation went on: on **`opencode-go/deepseek-v4.1-flash`** it was asked to remember a word; switched in the
  composer to `anthropic/claude-haiku-4-5`, the account answered **429 (rate limit)** and the turn ended in a notice
  in the room; switched to **`llamacpp-nidavellir/qwen3.5-4b-3050@q4_k_s`**, it ran `uname -s` as a step and
  answered "Linux, juniper.", remembering the word from the other provider.
- **Killed:** `kill -9` of pi (pid 579958); the next message started pi again on its session file (pid 711540) and it
  answered "The word is "juniper", and `uname -s` returned "Linux"."
- **Memory:** 123 to 127 MB resident while idle between turns (budget 300 MB). With the quiet stop set to 120 s for the
  run (the default is an hour), pi stopped by itself (`stopped (idle)`), the panel said *idle, starts with the next
  message (stopped: idle)*, and no pi process of the hall was left.
- No page errors in the console. Screenshots at 1440 and 390 px are in `docs/the-engines.md`.
- `tests/style-guard.sh`: clean.
