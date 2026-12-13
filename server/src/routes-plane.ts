import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { norm, viewerFor, type Viewer } from './library.js';
import { planeGet, planePost } from './plane.js';

/**
 * /api/plane: the rooms and threads of the plane (plan 259 §15.10), through track B's contract: they are read, and the
 * plane's own verbs on them (and a message to a thread) are passed on to it. A room or thread with no place is a house
 * room, the operator's alone; anyone else sees, and acts on, only those of their own places (Gimlé's access list in the
 * home). The plane does not filter; this does.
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

/** One room: its prompt, writer and schedule, and its threads; cut by place. */
planeApi.get('/rooms/:id', async (c) => {
  const v = who(c);
  const r = await planeGet<{ room: any; threads: any[] }>(`/rooms/${encodeURIComponent(c.req.param('id'))}`);
  if (r.state !== 'live') return c.json({ state: r.state, why: r.why }, r.why.includes('404') ? 404 : 200);
  if (!sees(v, r.data.room?.place)) return c.json({ error: 'There is no such room open to you.' }, 404);
  return c.json({ state: 'live', room: r.data.room, threads: (r.data.threads ?? []).filter((t) => sees(v, t.place ?? r.data.room?.place)) });
});

/** One thread in full: its runs, proofs, every event (the output), its tree and what may be done to it. */
planeApi.get('/threads/:id', async (c) => {
  const v = who(c);
  const r = await planeGet<{ thread: any }>(`/threads/${encodeURIComponent(c.req.param('id'))}`);
  if (r.state !== 'live') return c.json({ state: r.state, why: r.why }, r.why.includes('404') ? 404 : 200);
  if (!sees(v, r.data.thread?.place)) return c.json({ error: 'There is no such thread open to you.' }, 404);
  return c.json({ state: 'live', thread: r.data.thread });
});

/** A thread's events after a sequence number, so an open thread follows a live run. */
planeApi.get('/threads/:id/events', async (c) => {
  const v = who(c);
  const id = encodeURIComponent(c.req.param('id'));
  const head = await planeGet<{ thread: any }>(`/threads/${id}`);
  if (head.state !== 'live') return c.json({ state: head.state, why: head.why });
  if (!sees(v, head.data.thread?.place)) return c.json({ error: 'There is no such thread open to you.' }, 404);
  const after = Math.max(0, Number(c.req.query('after') ?? 0) || 0);
  const r = await planeGet<{ events: any[]; next: number }>(`/threads/${id}/events?after=${after}`);
  if (r.state !== 'live') return c.json({ state: r.state, why: r.why });
  return c.json({ state: 'live', events: r.data.events ?? [], next: r.data.next ?? after, thread: head.data.thread });
});

/**
 * The writes, each the plane's own verb. A write needs a JSON body (a cross-site form cannot send one without asking
 * first), and the reader must see the room or thread it acts on.
 */
const ROOM_VERBS = new Set(['run', 'pause', 'resume']);
const THREAD_VERBS = new Set(['retry', 'dismiss', 'archive', 'pin', 'unpin', 'hide', 'unhide', 'stop', 'interrupt', 'pause', 'resume']);
const isJson = (c: { req: { header: (k: string) => string | undefined } }) => (c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json');

planeApi.post('/rooms/:id/:verb', async (c) => {
  const { id, verb } = c.req.param();
  if (!ROOM_VERBS.has(verb)) return c.json({ error: `A room cannot be asked to ${verb}.` }, 400);
  if (!isJson(c)) return c.json({ error: 'A write must be sent as JSON.' }, 415);
  const v = who(c);
  const room = await planeGet<{ room: any }>(`/rooms/${encodeURIComponent(id)}`);
  if (room.state !== 'live') return c.json({ error: `The room cannot be reached: ${room.why}.` }, 502);
  if (!sees(v, room.data.room?.place)) return c.json({ error: 'There is no such room open to you.' }, 404);
  const r = await planePost<{ message?: string; thread_id?: string }>(`/rooms/${encodeURIComponent(id)}/${verb}`, {}, c.get('user').email);
  if (r.state !== 'live') return c.json({ error: r.why }, 409);
  return c.json({ ok: true, message: r.data.message ?? 'Done.', thread_id: r.data.thread_id ?? null });
});

planeApi.post('/threads/:id/messages', async (c) => {
  const id = c.req.param('id');
  if (!isJson(c)) return c.json({ error: 'A write must be sent as JSON.' }, 415);
  const body = await c.req.json().catch(() => ({})) as { text?: unknown };
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return c.json({ error: 'The message is empty.' }, 400);
  const v = who(c);
  const head = await planeGet<{ thread: any }>(`/threads/${encodeURIComponent(id)}`);
  if (head.state !== 'live') return c.json({ error: `The thread cannot be reached: ${head.why}.` }, 502);
  if (!sees(v, head.data.thread?.place)) return c.json({ error: 'There is no such thread open to you.' }, 404);
  const r = await planePost<{ message?: string }>(`/threads/${encodeURIComponent(id)}/messages`, { text: text.slice(0, 20_000) }, c.get('user').email);
  if (r.state !== 'live') return c.json({ error: r.why }, 409);
  return c.json({ ok: true, message: r.data.message ?? 'Sent.' });
});

planeApi.post('/threads/:id/:verb', async (c) => {
  const { id, verb } = c.req.param();
  if (!THREAD_VERBS.has(verb)) return c.json({ error: `A thread cannot be asked to ${verb}.` }, 400);
  if (!isJson(c)) return c.json({ error: 'A write must be sent as JSON.' }, 415);
  const v = who(c);
  const head = await planeGet<{ thread: any }>(`/threads/${encodeURIComponent(id)}`);
  if (head.state !== 'live') return c.json({ error: `The thread cannot be reached: ${head.why}.` }, 502);
  if (!sees(v, head.data.thread?.place)) return c.json({ error: 'There is no such thread open to you.' }, 404);
  const allowed: string[] = head.data.thread?.actions ?? [];
  if (!allowed.includes(verb)) return c.json({ error: `This thread cannot ${verb} now; it is ${head.data.thread?.state}.` }, 409);
  const r = await planePost<{ message?: string; thread_id?: string }>(`/threads/${encodeURIComponent(id)}/${verb}`, {}, c.get('user').email);
  if (r.state !== 'live') return c.json({ error: r.why }, 409);
  return c.json({ ok: true, message: r.data.message ?? 'Done.', thread_id: r.data.thread_id ?? null });
});

/** The threads, newest first, searched by the plane when asked; cut by place. */
planeApi.get('/threads', async (c) => {
  const v = who(c);
  const q = (c.req.query('q') ?? '').slice(0, 200);
  const r = await planeGet<{ threads: any[] }>(`/threads${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  if (r.state !== 'live') return c.json({ state: r.state, why: r.why, threads: [] });
  return c.json({ state: 'live', threads: (r.data.threads ?? []).filter((t) => sees(v, t.place)) });
});
