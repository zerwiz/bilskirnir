import { Hono, type Context } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { viewerFor } from './library.js';
import { forged } from './routes-fleet-board.js';
import { MeetingError, list, send, show, stop } from './meetings.js';

/** /api/meetings: the operator's meetings. Every route is the operator's alone: a transcript is private. */
export const meetingsApi = new Hono<AuthVars>();
meetingsApi.use('*', requireUser);
meetingsApi.use('*', async (c, next) => {
  if (!viewerFor(c.get('user').email ?? '').operator) return c.json({ error: 'Meetings are the operator’s alone.' }, 403);
  await next();
});

async function answer(c: Context, work: () => Promise<unknown>) {
  try { return c.json(await work() as any); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, e instanceof MeetingError ? e.status : 500); }
}

meetingsApi.get('/', (c) => answer(c, list));
meetingsApi.get('/:id', (c) => answer(c, () => show(c.req.param('id'))));
meetingsApi.post('/send', async (c) => {
  const refusal = forged(c);
  if (refusal) return refusal;
  const body = await c.req.json().catch(() => ({}));
  return answer(c, () => send(body));
});
meetingsApi.post('/:id/stop', (c) => forged(c) ?? answer(c, () => stop(c.req.param('id'))));
