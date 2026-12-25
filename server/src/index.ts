import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import { env } from './env.js';
import { api } from './routes.js';
import { attachVncRelay } from './vnc.js';
import { attachHouseRealtime } from './voice-house.js';
import { initRoutines } from './routines.js';
import { initTriggers } from './triggers.js';
import { initProactive } from './proactive.js';
import { initSubagents } from './agent/subagents.js';
import { initRooms } from './agent/rooms.js';
import { checkinsApi } from './routes-proactive.js';
import { calendarApi } from './routes-calendar.js';
import { roomsApi } from './routes-rooms.js';
import { nornirApi } from './routes-nornir.js';
import { fleetBoardApi } from './routes-fleet-board.js';
import { meetingsApi } from './routes-meetings.js';
import { callsApi } from './routes-calls.js';
import { reportApi } from './routes-report.js';
import { hallApi } from './routes-hall.js';
import { figuresApi } from './routes-figures.js';
import { doorsApi } from './routes-doors.js';
import { todosApi } from './routes-todos.js';
import { conversationsApi } from './routes-conversations.js';
import { libraryApi } from './routes-library.js';
import { planeApi } from './routes-plane.js';
import { handsApi } from './routes-hands.js';
import { docsApi, docsRuntimeApi } from './routes-docs.js';
import { enqueue, expireStaleApprovals } from './agent/loop.js';
import { desSelfTest } from './lib/des.js';
import { configApi } from './routes-config.js';
import { startIdleWatcher } from './idle.js';
import { mcpApi } from './mcp.js';
import { initEngines, stopTestHallGateways } from './engine.js';
import { stopAllPi } from './pi-engine.js';

if (!desSelfTest()) throw new Error('DES self-test failed');
initSubagents();
initRooms();
// Approvals wait in memory; whatever was still open when the last process stopped can no longer be answered.
expireStaleApprovals();

const app = new Hono();
app.get('/api/health', (c) => c.json({ ok: true, engine: 'hermes' }));
// The app's tools for the agent engines (MCP).
app.route('/mcp', mcpApi);
app.route('/api/checkins', checkinsApi);
app.route('/api/calendar', calendarApi);
app.route('/api/rooms', roomsApi);
app.route('/api/nornir', nornirApi);
app.route('/api/fleet-board', fleetBoardApi);
app.route('/api/meetings', meetingsApi);
app.route('/api/calls', callsApi);
app.route('/api/report', reportApi);
app.route('/api/hall', hallApi);
app.route('/api/figures', figuresApi);
app.route('/api/doors', doorsApi);
app.route('/api/todos', todosApi);
app.route('/api/conversations', conversationsApi);
app.route('/api/library', libraryApi);
app.route('/api/plane', planeApi);
app.route('/api/hands', handsApi);
app.route('/api/docs-runtime', docsRuntimeApi);
app.route('/api/docs', docsApi);
app.route('/api', api);
app.route('/api', configApi);

// Serve the built web app in production.
const webDist = path.resolve(new URL('.', import.meta.url).pathname, '../../web/dist');
if (fs.existsSync(webDist)) {
  // plan 275 (2026-11-13): index.html names the hashed bundles, so it must never be cached — Electron kept an old one
  // and the window showed yesterday's face after a rebuild. The hashed assets themselves may be cached.
  app.use('*', async (c, next) => { await next(); if ((c.res.headers.get('content-type') ?? '').includes('text/html')) c.header('Cache-Control', 'no-cache'); });
  app.use('/*', serveStatic({ root: path.relative(process.cwd(), webDist) }));
  app.get('*', (c) => c.html(fs.readFileSync(path.join(webDist, 'index.html'), 'utf8')));
}

const server = serve({ fetch: app.fetch, port: env.port, hostname: env.host }, (info) => console.log(`[grokbot] server on http://localhost:${info.port}`));
attachVncRelay(server as unknown as Server);
attachHouseRealtime(server as unknown as Server);
// GROKBOT_NO_SCHEDULER=1 for extra dev/test servers sharing a database copy, so routines and triggers don't fire twice.
if (process.env.GROKBOT_NO_SCHEDULER !== '1') {
  initRoutines(enqueue);
  void initTriggers(enqueue);
initProactive(enqueue);
} else console.log('[grokbot] scheduler disabled (GROKBOT_NO_SCHEDULER=1)');
startIdleWatcher();
initEngines();

// plan 259 §15.7: every conversation's pi is closed on the way out (its session file keeps the conversation)
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => { void Promise.allSettled([stopAllPi('the hall stopped'), stopTestHallGateways()]).finally(() => process.exit(0)); setTimeout(() => process.exit(0), 10_000).unref(); });
}
