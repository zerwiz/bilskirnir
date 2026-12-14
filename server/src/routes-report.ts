import { Hono, type Context } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { viewerFor } from './library.js';
import { env } from './env.js';
import { door, run } from './lib/ymir.js';

/** /api/report: the "Report a problem" button. One row in the problem register and a wake, through Ymir's one door. */
export const reportApi = new Hono<AuthVars>();
reportApi.use('*', requireUser);

/** The same lock the Fleet board's write door keeps: JSON by name (it forces a preflight) and our own Origin. */
function forged(c: Context): boolean {
  if (!/^application\/json\s*(;|$)/i.test(c.req.header('content-type') ?? '')) return true;
  const origin = c.req.header('origin');
  if (origin === undefined) return false;
  const host = (url: string) => { try { return new URL(url).host; } catch { return ''; } };
  const from = host(origin);
  return !from || (from !== c.req.header('host') && from !== host(env.publicUrl));
}

reportApi.post('/', async (c) => {
  if (forged(c)) return c.json({ reason: 'This report came from another page, so it was not passed on.' }, 403);
  const user = c.get('user');
  if (!viewerFor(user.email ?? '').operator) return c.json({ reason: 'Only the operator may file a report here.' }, 403);
  const body = await c.req.json().catch(() => ({}));
  const page = String(body?.page ?? '').slice(0, 60) || 'Bilskirnir';
  const text = String(body?.text ?? '').trim().slice(0, 900);
  if (!text) return c.json({ reason: 'An empty report says nothing.' }, 400);
  const script = door('bin', 'records', 'report-problem.sh');
  if (!script) return c.json({ reason: 'The Ymir runtime here has no report door yet.' }, 502);
  const ran = await run('/bin/bash', [script, '--page', page, '--text', text], 300_000);
  const filed = /filed (P-\d+)/.exec(ran.out);
  if (!filed || (ran.code !== 0 && ran.code !== 4)) return c.json({ reason: 'The problem register refused the report.' }, 502);
  const woke = ran.code === 0 ? 'the arm holder is woken' : 'no arm could be woken: it waits in the register';
  return c.json({ said: `filed ${filed[1]} — ${woke}` });
});
