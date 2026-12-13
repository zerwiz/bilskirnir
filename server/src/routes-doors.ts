import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { checkDoor, doorsReport } from './doors.js';
import { viewerFor } from './library.js';

/** /api/doors: the house's doors and their state, asked when read. */
export const doorsApi = new Hono<AuthVars>();
doorsApi.use('*', requireUser);

doorsApi.get('/', async (c) => c.json(await doorsReport()));

/**
 * Check one door now (brief item 5): the operator's alone, since the bell's check sends him a real notice. A write: it
 * must come as JSON, which a page of another site cannot send without asking first.
 */
doorsApi.post('/:id/check', async (c) => {
  if (!viewerFor(c.get('user').email).operator) return c.json({ error: 'Only the operator checks the doors.' }, 403);
  if (!(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) return c.json({ error: 'A check must be sent as JSON.' }, 415);
  const r = await checkDoor(c.req.param('id'));
  return r ? c.json(r) : c.json({ error: 'There is no such door.' }, 404);
});
