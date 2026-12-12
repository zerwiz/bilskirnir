import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { norm, viewerFor, type Viewer } from './library.js';
import { planeGet } from './plane.js';

/**
 * /api/plane: the rooms and threads of the plane (plan 259 §15.10), read through track B's contract, read-only. A room
 * or thread with no place is a house room, the operator's alone; anyone else sees only those of their own places
 * (Gimlé's access list in the home). The plane does not filter; this does.
 */
export const planeApi = new Hono<AuthVars>();
planeApi.use('*', requireUser);

const who = (c: { get: (k: 'user') => { email: string } }) => viewerFor(c.get('user').email);
const sees = (v: Viewer, place: string | null | undefined) => v.operator || (!!place && v.places.has(norm(place)));

/** Whether the plane answers, for the sidebar. */
planeApi.get('/status', async (c) => {
  const r = await planeGet<{ ok: boolean; version?: string }>('/health', true);
  return c.json(r.state === 'live' ? { state: 'live', version: r.data.version ?? null } : r);
});

/** The rooms, and what needs the reader, cut by place. */
planeApi.get('/rooms', async (c) => {
  const v = who(c);
  const [rooms, needs] = await Promise.all([planeGet<{ rooms: any[] }>('/rooms'), planeGet<{ needs: any[] }>('/needs')]);
  if (rooms.state !== 'live') return c.json({ state: rooms.state, why: rooms.why, rooms: [], needs: [] });
  return c.json({
    state: 'live',
    rooms: (rooms.data.rooms ?? []).filter((r) => sees(v, r.place)),
    needs: needs.state === 'live' ? (needs.data.needs ?? []).filter((n) => sees(v, n.place)) : [],
    ...(needs.state !== 'live' ? { needsWhy: needs.why } : {}),
  });
});

/** The threads, newest first, searched by the plane when asked; cut by place. */
planeApi.get('/threads', async (c) => {
  const v = who(c);
  const q = (c.req.query('q') ?? '').slice(0, 200);
  const r = await planeGet<{ threads: any[] }>(`/threads${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  if (r.state !== 'live') return c.json({ state: r.state, why: r.why, threads: [] });
  return c.json({ state: 'live', threads: (r.data.threads ?? []).filter((t) => sees(v, t.place)) });
});
