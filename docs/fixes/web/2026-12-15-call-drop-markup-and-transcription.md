# Three faults on one call: a dropped line, markup in her voice, and a voice message that would not transcribe

All three came from the operator's phone on 2026-12-15, after the 15 s give-up was mended (see the fix note of the same day).

**1. "Call dropped" after 46 s.** The line between the phone and the hall was lost (the heart's logs show the hall's
relay closing both ends at 14:37:53; nothing at the engine, the gate or the idle watcher cut it: the engine kept its
seat, there was no refusal). A call treated any lost line as the end. Now (`web/src/voice/call.ts`) a lost line is
opened again, six tries over about 36 s with the microphone kept, and the bar says "Reconnecting…"; the call ends only
when every try fails. The relay (`voice-house.ts`) also pings both ends every 20 s, so a proxy does not idle a quiet
line out and a dead end is found.

**2. "</DSML invoke> </DSML calls>" spoken and written.** DeepSeek's own tool-call markup came back as plain content.
It is taken out in three places: Ymir's `bin/voice/head-proxy.py` (in front of the speech engine, so it is never
spoken: streamed or whole, a tag split across pieces, a whole call block dropped with its arguments), the hall's
store (`lib/markup.ts`, every agent message, so chat and call lines never carry it), and the call page's captions.
The calls inside such a block are dropped, not run: a model that writes its call as text has not called anything.

**3. "Transcription failed".** The hall on the heart ran `ffmpeg` to read the phone's recording, and there is none on
its PATH (`spawn ffmpeg ENOENT`). `findFfmpeg()` now looks on PATH, then at the copies Hermes and Playwright bring.
The heart has Hermes' (`~/.hermes/tools/ffmpeg-*/bin/ffmpeg`); the ear (faster-whisper) then hears the file (measured:
a webm sentence came back word for word in 9 s).

**Tests.** `tests/call-markup.mts` (the exact string, every cut of it, a block, plain `<`/`>`, ffmpeg lookup) and
Ymir's `bin/voice/tests/test_head_proxy_markup.py` (through the real proxy, streamed and whole).
