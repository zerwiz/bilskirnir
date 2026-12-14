# Your calls: the page is now proven in a real window

**Problem.** Your calls (`#calls`) had server tests only. Nothing showed that the page itself draws and fits a phone.

**Fix.** `tests/calls-screens.mjs` drives the page in Chromium at 1440 and 390 px, against the invented home of
`tests/calls-fixture.mjs`. It sees one call from each of the four sources, picks and sends an answer, sees the done
line, and sees a door's refusal on its card. It checks for no page error, no sideways scroll, and every control named
and at least 44 px. It sends nothing to a hall that shows any other call.

**Proof.** `node tests/calls-screens.mjs <url> <fixture-dir>` (commands in the file's header): every check holds.
Pictures: `docs/img/your-calls/`.
