# Your calls: the page is now proven in a real window

**Problem.** Your calls (`#calls`) had server tests only. Nothing showed that the page itself draws and fits a phone.

**Fix.** `tests/calls-screens.mjs` drives the page in Chromium at 1440 and 390 px, against the invented home of
`tests/calls-fixture.mjs`. It sees one call from each of the four sources, picks and sends an answer, sees the done
line, and sees a door's refusal on its card. It checks for no page error, no sideways scroll, and every control named
and at least 44 px. It sends nothing to a hall that shows any other call.

**The fixture deletes only its own directory.** `calls-fixture.mjs` took any path and removed `<path>/home` before the
hall was checked. It now makes a fresh directory under the temp directory and resets only a directory it made; any
other path is refused, and the hall is checked first. `node tests/calls-fixture.test.mjs` plants a file outside and
sees that it survives.

**Proof.** `node tests/calls-screens.mjs <url> <fixture-dir>` (commands in the file's header): every check holds.
Pictures: `docs/img/your-calls/`.
