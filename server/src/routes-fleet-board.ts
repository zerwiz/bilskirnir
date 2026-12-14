import { Hono, type Context } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { viewerFor } from './library.js';
import { env } from './env.js';
import { BoardError, board, checkTell, tell } from './fleet-board.js';

/** /api/fleet-board: every machine's room and every claim (cached 60 s by the door); the operator may tell all agents. */
export const fleetBoardApi = new Hono<AuthVars>();
fleetBoardApi.use('*', requireUser);

fleetBoardApi.get('/', async (c) => {
  try { return c.json(await board(c.req.query('fresh') === '1')); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, e instanceof BoardError ? 503 : 500); }
});

/**
 * A tap here carries the operator's session cookie and speaks under their stamp, so another page must not be able to make
 * it. `c.req.json()` reads a text/plain body too, which a browser sends across origins without asking first, and every
 * port on loopback is the "same site" to a Lax cookie. So: JSON by name only (that header forces a preflight, which the
 * hall never answers), and an Origin, when one is sent, must be the hall's own.
 */
export function forged(c: Context): Response | null {
  if (!/^application\/json\s*(;|$)/i.test(c.req.header('content-type') ?? '')) return c.json({ error: 'Send the order as application/json.' }, 415);
  const origin = c.req.header('origin');
  if (origin === undefined) return null;
  // the address the request itself was sent to, or the hall's configured public one (a proxy may rewrite Host)
  const host = (url: string) => { try { return new URL(url).host; } catch { return ''; } };
  const from = host(origin);
  if (from && (from === c.req.header('host') || from === host(env.publicUrl))) return null;
  return c.json({ error: 'This order came from another page, so it was not passed on.' }, 403);
}

fleetBoardApi.post('/tell', async (c) => {
  const refusal = forged(c);
  if (refusal) return refusal;
  const user = c.get('user');
  // A tap here is stamped as the Allfather's own word, so only the operator may tap it.
  if (!viewerFor(user.email ?? '').operator) return c.json({ error: 'Only the operator may speak to every agent.' }, 403);
  let order;
  try { order = checkTell(await c.req.json().catch(() => ({}))); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, 400); }
  try { return c.json(await tell(order, 'the Allfather, by a tap on Bilskirnir’s Fleet board')); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, e instanceof BoardError ? 502 : 500); }
});
