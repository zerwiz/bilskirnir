## the bell · 2026-11-28 — a waiting approval reaches you with the window closed

### Why
An approval card waited unseen and expired after 25 minutes.

### What changed
Each new card calls Ymir's `bin/notify/send.sh` once, severity HIGH, keyed by the card, naming the agent and the
question. That door sends the desktop notice, and Telegram where it is set up; when it hands the line to a live agent
it holds the raw Telegram post for its own wait (10 minutes by default), inside the card's 25. A command the engine
wants to run is not quoted in the line. `BILSKIRNIR_BELL=0` silences it.

### Proof
`server/test/bell.test.ts` with a stand-in door. No real notice was sent.
