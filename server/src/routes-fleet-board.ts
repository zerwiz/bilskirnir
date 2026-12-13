import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { viewerFor } from './library.js';
import { BoardError, board, checkTell, tell } from './fleet-board.js';

/** /api/fleet-board: every machine's room and every claim (cached 60 s by the door); the operator may tell all agents. */
export const fleetBoardApi = new Hono<AuthVars>();
fleetBoardApi.use('*', requireUser);

fleetBoardApi.get('/', async (c) => {
  try { return c.json(await board(c.req.query('fresh') === '1')); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, e instanceof BoardError ? 503 : 500); }
});

fleetBoardApi.post('/tell', async (c) => {
  const user = c.get('user');
  // A tap here is stamped as the Allfather's own word, so only the operator may tap it.
  if (!viewerFor(user.email ?? '').operator) return c.json({ error: 'Only the operator may speak to every agent.' }, 403);
  let order;
  try { order = checkTell(await c.req.json().catch(() => ({}))); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, 400); }
  try { return c.json(await tell(order, 'the Allfather, by a tap on Bilskirnir’s Fleet board')); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, e instanceof BoardError ? 502 : 500); }
});
