// How long a call waits for the house voice to answer before it gives up.
//
// The house voice sleeps when unused (its idle watcher stops the engine after five quiet minutes). The voice gate
// wakes it on connect, and loading the model takes up to about a minute, during which the gate sends nothing: it
// says "session.created" only once the engine holds the seat. The gate itself waits up to 150 s
// (YMIR_VOICE_WAKE_SECONDS); the call waits a little less, so the gate's own refusal is the answer when it comes.
// Plan 420 follow-up (2026-12-15): the first version waited 15 s and ended a call that was only waking ("Couldn't connect").
export const CONNECT_WAIT_MS = 120_000;
/** After this long without an answer the bar says the voice is waking, not just "Connecting…". */
export const WAKING_NOTE_AFTER_MS = 3_000;
export const WAKING_NOTE = 'Waking the house voice — up to a minute…';
