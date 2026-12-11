import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { list, read, shelves, START_PAGE, viewerFor } from './library.js';

/**
 * /api/library: the Library over the house (plan 259 §15.13), read-only. Every answer is cut to what the signed-in
 * person may read; there is no write here, by design. The bots' own Library stays at /api/bots/:id/files.
 */
export const libraryApi = new Hono<AuthVars>();
libraryApi.use('*', requireUser);

const who = (c: { get: (k: 'user') => { email: string } }) => viewerFor(c.get('user').email);

libraryApi.get('/', (c) => {
  const v = who(c);
  return c.json({ operator: v.operator, start: v.operator ? START_PAGE : null, shelves: shelves(v) });
});

libraryApi.get('/list', (c) => {
  const r = list(who(c), c.req.query('path') ?? '');
  return 'error' in r ? c.json({ error: r.error }, r.status as 404) : c.json(r);
});

libraryApi.get('/file', (c) => {
  const r = read(who(c), c.req.query('path') ?? '');
  return 'error' in r ? c.json({ error: r.error }, r.status as 404) : c.json(r);
});
