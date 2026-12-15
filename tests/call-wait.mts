// The call waits long enough for a sleeping house voice to wake (2026-12-15: a call ended "Couldn't connect" after 16 s
// because the engine was asleep and took 46 s to load). No browser, no engine.
//
//   cd <repo> && npx tsx tests/call-wait.mts
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { CONNECT_WAIT_MS, WAKING_NOTE_AFTER_MS } from '../web/src/voice/connect-wait.js';
import { relayHouseRealtime } from '../server/src/voice-house.js';

let failed = 0;
const ok = (name: string, cond: boolean, detail = '') => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); if (!cond) failed++; };

// measured cold wake of the GPU engine: 46 s; the gate's own limit is 150 s (YMIR_VOICE_WAKE_SECONDS)
ok('the call waits longer than a cold engine wake (46 s)', CONNECT_WAIT_MS > 60_000, `${CONNECT_WAIT_MS} ms`);
ok('the call gives up before the gate does (150 s), so the gate\'s refusal is heard first', CONNECT_WAIT_MS < 150_000);
ok('the waking note shows early', WAKING_NOTE_AFTER_MS <= 5_000);

// a sleeping-engine stand-in: it says nothing for 2 s (as the gate does while it wakes), then session.created.
// The relay must hold the line open and carry the late frame, not drop it.
const engine = http.createServer();
const wss = new WebSocketServer({ server: engine });
wss.on('connection', (ws) => { setTimeout(() => ws.send(JSON.stringify({ type: 'session.created' })), 2000); });
await new Promise<void>((r) => engine.listen(0, '127.0.0.1', () => r()));
const port = (engine.address() as AddressInfo).port;
const { house } = await import('../server/src/voice-house.js');
(house as { realtimeUrl: string }).realtimeUrl = `ws://127.0.0.1:${port}/v1/realtime`;
const front = http.createServer();
const relayWss = new WebSocketServer({ server: front });
relayWss.on('connection', (c) => relayHouseRealtime(c));
await new Promise<void>((r) => front.listen(0, '127.0.0.1', () => r()));
const t0 = Date.now();
const got = await new Promise<string>((resolve) => {
  const ws = new WebSocket(`ws://127.0.0.1:${(front.address() as AddressInfo).port}/`);
  const t = setTimeout(() => resolve('timeout'), 8000);
  ws.on('message', (d) => { clearTimeout(t); resolve(JSON.parse(String(d)).type); ws.close(); });
  ws.on('close', () => { clearTimeout(t); resolve('closed'); });
});
ok('the relay carries a late session.created from a waking engine', got === 'session.created', `${got} after ${Date.now() - t0} ms`);
process.exit(failed ? 1 : 0);
