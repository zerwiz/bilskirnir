import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { list, norm, plan, read, resolveRef, search, shelves, START_PAGE, viewerFor } from './library.js';
import { planeGet, type ThreadRef } from './plane.js';
import { db } from './db.js';
import { conversationsHolding } from './conversations.js';

/**
 * /api/library: the Library over the house (plan 259 §15.13), read-only. Every answer is cut to what the signed-in
 * person may read; there is no write here, by design. The bots' own Library stays at /api/bots/:id/files.
 */
export const libraryApi = new Hono<AuthVars>();
libraryApi.use('*', requireUser);

const who = (c: { get: (k: 'user') => { email: string } }) => viewerFor(c.get('user').email);

libraryApi.get('/', (c) => {
  const v = who(c);
  // the realms a reader other than the operator is given, so the page can say what they see and why
  return c.json({ operator: v.operator, realms: v.operator ? null : [...v.realms].sort(), start: v.operator ? START_PAGE : null, shelves: shelves(v) });
});

libraryApi.get('/list', (c) => {
  const r = list(who(c), c.req.query('path') ?? '');
  return 'error' in r ? c.json({ error: r.error }, r.status as 404) : c.json(r);
});

libraryApi.get('/file', (c) => {
  const r = read(who(c), c.req.query('path') ?? '');
  return 'error' in r ? c.json({ error: r.error }, r.status as 404) : c.json(r);
});

/** Where the paths a page names lead in the Library: `{ refs: [...], from }` → `{ found: { ref: path } }`. Reads only. */
libraryApi.post('/resolve', async (c) => {
  const b = await c.req.json<{ refs?: unknown; from?: unknown }>().catch(() => ({} as { refs?: unknown; from?: unknown }));
  const refs = Array.isArray(b.refs) ? b.refs.filter((r): r is string => typeof r === 'string').slice(0, 400) : [];
  const from = typeof b.from === 'string' ? b.from : undefined;
  const v = who(c);
  const found: Record<string, string> = {};
  for (const r of refs) { const p = resolveRef(v, r, from); if (p) found[r] = p; }
  return c.json({ found });
});

/**
 * Search the titles, paths and text of everything this person may read, and the past conversations of their own
 * agents (plan 396 rank 7), each conversation once. A conversation opens at `conv:<agent>/<generation>`.
 */
libraryApi.get('/search', (c) => {
  const q = (c.req.query('q') ?? '').slice(0, 200);
  const files = search(who(c), q);
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length >= 2).slice(0, 8);
  const bots = words.length
    ? db.prepare("SELECT id, name, generation FROM bots WHERE user_id=? AND COALESCE(hidden,0)=0 ORDER BY name").all(c.get('user').id) as { id: string; name: string; generation: number }[]
    : [];
  const conversations = bots.flatMap((b) => conversationsHolding(b.id, b.generation, words).map((h) => ({
    path: `conv:${b.id}/${h.generation}`, agent: b.name, generation: h.generation, current: h.current, role: h.role, snippet: h.snippet, at: h.at,
  }))).sort((a, b) => b.at - a.at).slice(0, 30);
  return c.json({ ...files, conversations });
});

/**
 * A plan with its status line and CHANGE LOG, and, when the plane answers, the threads that mention it and their pull
 * requests (plan 259 §15.5 row 14). A thread with no place is the operator's alone; others are cut by place.
 */
libraryApi.get('/plan', async (c) => {
  const v = who(c);
  const p = plan(v, c.req.query('path') ?? '');
  if ('error' in p) return c.json({ error: p.error }, p.status as 400);
  if (p.number === null) return c.json({ ...p, plane: { state: 'live', threads: [] } });
  const r = await planeGet<{ threads: ThreadRef[] }>(`/threads?q=${encodeURIComponent(`plan ${p.number}`)}`);
  if (r.state !== 'live') return c.json({ ...p, plane: { state: r.state, why: r.why, threads: [] } });
  const mine = (t: ThreadRef) => v.operator || (t.place !== null && v.places.has(norm(t.place)));
  // the plane searches titles, purposes and messages; its answer is taken as it is
  const threads = (r.data.threads ?? []).filter(mine)
    .map((t) => ({ id: t.id, title: t.title, state: t.state, updated_at: t.updated_at ?? null, purpose: t.purpose ?? null, pr: t.pr ?? null }));
  return c.json({ ...p, plane: { state: 'live', threads } });
});
