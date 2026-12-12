# 2026-12-12 · Dictation goes through Rödd's ear, not a second speech stack

## What

Plan 259 §15.9 track D, item 5: voice input dictates into the composer through Rödd's ear, never a second speech
stack. The hall's server ran its own `whisper-cli` with its own flags beside Ymir's `bin/voice/ear.sh`. The
composer's mic button was also drawn and touched at 28 px, under the house's 44 px target.

## The fix

- `server/src/voice-house.ts`: `whisperTranscribe` makes the browser's recording a 16 kHz wav, then calls
  `ear.sh <wav> --model <model> [--language xx] [--cpu] --json` from the pin (`$YMIR_RUNTIME_DIR/bin/voice/ear.sh`,
  or `BILSKIRNIR_EAR`), and reads its JSON. The engine and model the hall names (`BILSKIRNIR_WHISPER_CLI`,
  `BILSKIRNIR_WHISPER_MODEL`, `BILSKIRNIR_WHISPER_GPU=off` → `--cpu`) are handed to the ear. Silence the ear measured
  (exit 3) is no words. An ear that is missing, fails, or is too old for `--json` is named in the error.
  Needs zerwiz/ymir#1070 (`--json`) in the pin.
- The voice status says whether the ear's door is here (`ear.door`).
- `web/src/styles/voice.css`: the composer's round buttons answer a 44 px touch; they still look 28 px.

## Proof

- `node --import tsx --test test/hands-ear.test.ts` (server) — 4 pass: the hall hands the ear a wav with the
  model, language, `--cpu` and engine, and reads `He said "yes", then left.` from its JSON; silence is no words; a
  failing, too-old or missing ear is named; and with `HANDS_REAL_EAR` set to the ear of zerwiz/ymir#1070, the real ear
  hears a webm/opus recording: *"Hey, can you look up the current weather in Tokyo for me?"*.
- `node tests/dictation-window.mjs <web> <wav>` — a real Chromium whose fake microphone plays the recording: tap
  Dictate, tap Stop dictation, the words arrive in the composer through the hall and the real ear (whisper.cpp,
  small.en, CPU), at 1440 and 390 px, in 7–10 s; the mic answers a touch 21 px from its centre on every side; no
  page error. Both widths: ok.
- On the way it showed why proof matters: a hall started with a throwaway HOME found no engine, and the ear said so
  in the composer's error ("no engine … install one"), instead of guessing.

## Where

`server/src/voice-house.ts`, `server/test/hands-ear.test.ts`, `web/src/styles/voice.css`,
`tests/dictation-window.mjs`, `README.md`, `docs/ARCHITECTURE.md`.

## Review fixes (2026-12-12, the design steward's review)

The first fix grew each 28 px round button's touch zone to 44 px with an invisible ring, but the buttons sit 8 px
apart, so neighbouring zones overlapped and a tap between them went to whichever came later. Now, on a touch screen
(`pointer: coarse`), the composer's round buttons are drawn at 44 px, and a mouse keeps the 28 px circles (above the
24 px floor) with their gap. `tests/dictation-window.mjs` checks the mic's drawn size (44 px on the phone, 24 px with
a mouse) and that no other control lies over any edge of it. Both widths ok, the words arriving through the real ear.
