import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { viewerFor } from './library.js';
import { forged } from './routes-fleet-board.js';
import { CallError, answerCall, readCalls } from './calls.js';

/** /api/calls: the operator's open decisions, and his answer to one. Nobody else may read or answer them. */
export const callsApi = new Hono<AuthVars>();
callsApi.use('*', requireUser);
callsApi.use('*', async (c, next) => {
  if (!viewerFor(c.get('user').email ?? '').operator) return c.json({ error: 'These are the operator’s own calls.' }, 403);
  await next();
});

callsApi.get('/', (c) => {
  try { return c.json(readCalls()); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, e instanceof CallError ? e.status : 500); }
});

callsApi.post('/answer', async (c) => {
  const refusal = forged(c);
  if (refusal) return refusal;
  const body = await c.req.json().catch(() => ({}));
  try { return c.json(await answerCall(String(body?.id ?? ''), String(body?.answer ?? ''))); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, e instanceof CallError ? e.status : 500); }
});
