import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import * as docs from './docs.js';
import { DocError } from './docs.js';
import { ask, AskError } from './docs-ask.js';
import { cspFor, frameHtml, runtimeFile } from './artifact-frame.js';
import { viewerFor } from './library.js';

/**
 * /api/docs: the Docs and Artifacts panel's door (plan 452). Every route is the signed-in person's own; a write must
 * come as JSON, which a page of another site cannot send without asking first.
 */
export const docsApi = new Hono<AuthVars>();
docsApi.use('*', requireUser);

const uid = (c: { get: (k: 'user') => { id: string } }) => c.get('user').id;
const asJson = (c: any) => (c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json');

docsApi.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && !asJson(c) && c.req.method !== 'DELETE') return c.json({ error: 'A change must be sent as JSON.' }, 415);
  await next();
});

// a refusal is words with a status, never a stack trace
docsApi.onError((e, c) => {
  if (e instanceof DocError) return c.json({ error: e.message }, e.status as 400);
  if (e instanceof AskError) return c.json({ error: e.message }, e.status as 502);
  console.error('docs:', e);
  return c.json({ error: 'The document door failed.' }, 500);
});

const body = async (c: any) => (await c.req.json().catch(() => ({}))) as Record<string, any>;

docsApi.get('/', (c) => c.json({ docs: docs.listDocs(uid(c)), kinds: docs.KINDS }));

docsApi.post('/', async (c) => {
  const b = await body(c);
  const d = docs.create(uid(c), { title: String(b.title ?? 'Untitled'), kind: b.kind, body: typeof b.body === 'string' ? b.body : '', lang: typeof b.lang === 'string' ? b.lang : null, by: 'you' });
  return c.json(d, 201);
});

/** Open a Library path (a plan, a runbook, a doc): it is read in place and kept as a doc that remembers where it came from. */
docsApi.post('/open', async (c) => {
  const b = await body(c);
  return c.json(docs.openFromLibrary(uid(c), viewerFor(c.get('user').email), String(b.path ?? ''), 'you'));
});

docsApi.get('/:id', (c) => c.json(docs.view(uid(c), c.req.param('id'))));

docsApi.get('/:id/version/:n', (c) => {
  const d = docs.getDoc(uid(c), c.req.param('id'));
  const n = Number(c.req.param('n'));
  const v = docs.versionBody(d.id, n);
  return v === null ? c.json({ error: 'There is no such version.' }, 404) : c.json({ n, body: v });
});

docsApi.post('/:id/edit', async (c) => {
  const b = await body(c);
  const r = docs.edit(uid(c), c.req.param('id'), { find: b.find, replace: b.replace, append: b.append, prepend: b.prepend, body: b.body, after: b.after, note: b.note, coalesce: b.coalesce === true }, 'you');
  return c.json(r);
});

docsApi.post('/:id/undo', async (c) => { const b = await body(c); return c.json(docs.undo(uid(c), c.req.param('id'), 'you', { expect: typeof b.expect === 'number' ? b.expect : undefined })); });

docsApi.post('/:id/restore', async (c) => c.json(docs.restore(uid(c), c.req.param('id'), Number((await body(c)).n), 'you')));

docsApi.post('/:id/save', async (c) => {
  const u = c.get('user');
  return c.json(await docs.save(u.id, viewerFor(u.email), c.req.param('id'), u.name || 'the operator'));
});

docsApi.patch('/:id', async (c) => c.json(docs.rename(uid(c), c.req.param('id'), String((await body(c)).title ?? ''))));

docsApi.delete('/:id', (c) => { docs.remove(uid(c), c.req.param('id')); return c.json({ ok: true }); });

/** The sandboxed page an artifact is drawn in. A markdown doc has no frame: the panel draws it itself. */
docsApi.get('/:id/frame', async (c) => {
  const d = docs.getDoc(uid(c), c.req.param('id'));
  if (d.kind === 'markdown') return c.json({ error: 'A Markdown document is drawn by the panel, not in a frame.' }, 400);
  const v = c.req.query('v');
  const text = v ? docs.versionBody(d.id, Number(v)) : docs.view(uid(c), d.id).body;
  if (text === null) return c.json({ error: 'There is no such version.' }, 404);
  const html = await frameHtml(d.kind, text, d.lang);
  c.header('Content-Security-Policy', cspFor());
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Cache-Control', 'no-store');
  return c.html(html);
});

// ---------- storage: the artifact's own, per doc, personal or shared ----------

docsApi.get('/:id/kv', (c) => {
  const scope = docs.kvScope(c.req.query('scope'));
  const key = c.req.query('key');
  if (key) { const v = docs.kvGet(uid(c), c.req.param('id'), scope, key); return v === null ? c.json({ error: 'No such key.' }, 404) : c.json({ key, value: v, scope }); }
  return c.json({ keys: docs.kvList(uid(c), c.req.param('id'), scope, c.req.query('prefix') ?? ''), scope });
});

docsApi.put('/:id/kv', async (c) => {
  const b = await body(c);
  docs.kvSet(uid(c), c.req.param('id'), docs.kvScope(b.scope), String(b.key ?? ''), String(b.value ?? ''));
  return c.json({ ok: true });
});

docsApi.delete('/:id/kv', (c) => { docs.kvDelete(uid(c), c.req.param('id'), docs.kvScope(c.req.query('scope')), c.req.query('key') ?? ''); return c.json({ ok: true }); });

/** AI inside an artifact: the question goes to the person's agent engine; no key is ever in the page. */
docsApi.post('/:id/ask', async (c) => {
  docs.getDoc(uid(c), c.req.param('id'));
  return c.json({ text: await ask(uid(c), String((await body(c)).prompt ?? '')) });
});

/** The open-source runtimes a frame loads (React, Mermaid). Public on purpose: a sandboxed frame sends no cookie. */
export const docsRuntimeApi = new Hono();
docsRuntimeApi.get('/:name', (c) => {
  const js = runtimeFile(c.req.param('name'));
  if (js === null) return c.text('not found', 404);
  c.header('Content-Type', 'text/javascript; charset=utf-8');
  c.header('Cache-Control', 'public, max-age=86400');
  c.header('X-Content-Type-Options', 'nosniff');
  return c.body(js);
});
