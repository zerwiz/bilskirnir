# A call to a sleeping house voice ended "Couldn't connect the call" after 16 s

**Problem.** From the Android app (0.3.1, a thin shell over the hall's page) a voice call to Nanna ended after 16 s
with "Couldn't connect the call". The chat worked. The same call from a desktop browser would have done the same.

**Cause.** The house voice sleeps: its idle watcher stops the engine after five quiet minutes. The call was made just
after it slept. The voice gate woke the engine on connect, and loading the model took 46 s. The gate sends nothing
until the engine holds the seat (`session.created`), and the page gave up after a hard 15 s (`call.ts`, the connect
timer). The gate was healthy: no refusal, its one seat was free. The engine was simply not up yet.

**Fix.** `web/src/voice/connect-wait.ts` holds the wait: 120 s (under the gate's own 150 s limit, so the gate's
refusal is heard first when there is one). After 3 s without an answer the call bar says "Waking the house voice — up
to a minute…" instead of "Connecting…". No change to the Android shell: the page is served by the hall, so the next
hall release carries the fix and the installed APK needs no update.

**Test.** `tests/call-wait.mts` checks the wait exceeds the measured 46 s wake and stays under the gate's limit, and
that the relay carries a `session.created` that arrives late from a waking engine.

**Also seen, not fixed here.** On the heart, `ffmpeg` is missing, so house dictation fails (`spawn ffmpeg ENOENT`).
