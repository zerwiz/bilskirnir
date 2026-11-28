import { Hono } from 'hono';
import type { Context } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { emitBot, getBotRow } from './store.js';
import { conversationRows, conversations, episodeLine, exportMarkdown, searchConversations, setThinkingOff } from './conversations.js';
import { door, lastLine, run } from './lib/ymir.js';

/** /api/conversations/:bot: an agent's conversations, for its owner only. */
export const conversationsApi = new Hono<AuthVars>();
conversationsApi.use('*', requireUser);

const own = (c: Context<AuthVars>) => {
  const b = getBotRow(c.req.param('bot') ?? '');
  return b && b.user_id === c.get('user').id ? b : null;
};

conversationsApi.get('/:bot', (c) => {
  const b = own(c);
  return b ? c.json({ conversations: conversations(b.id, b.generation) }) : c.json({ error: 'not found' }, 404);
});

conversationsApi.get('/:bot/search', (c) => {
  const b = own(c);
  return b ? c.json({ hits: searchConversations(b.id, b.generation, c.req.query('q') ?? '') }) : c.json({ error: 'not found' }, 404);
});

/** Thinking off, for the conversation that is open now only. */
conversationsApi.put('/:bot/thinking', async (c) => {
  const b = own(c);
  if (!b || b.kind === 'room') return c.json({ error: 'not found' }, 404);
  const { off } = await c.req.json<{ off?: unknown }>().catch(() => ({ off: undefined }));
  if (typeof off !== 'boolean') return c.json({ error: 'say off: true or false' }, 400);
  setThinkingOff(b.id, b.generation, off);
  emitBot(b.id);
  return c.json({ ok: true, off });
});

conversationsApi.get('/:bot/:generation/export', (c) => {
  const b = own(c);
  const generation = Number(c.req.param('generation'));
  const rows = b && Number.isInteger(generation) ? conversationRows(b.id, generation) : [];
  if (!b || !rows.length) return c.json({ error: 'not found' }, 404);
  const name = String(b.name).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'agent';
  return c.body(exportMarkdown(b.name, rows), 200, {
    'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${name}-${new Date(rows[0].createdAt).toISOString().slice(0, 10)}.md"`,
  });
});

/** Only when asked: one line about this conversation goes into the well. */
conversationsApi.post('/:bot/:generation/remember', async (c) => {
  const b = own(c);
  const one = b ? conversations(b.id, b.generation).find((x) => x.generation === Number(c.req.param('generation'))) : undefined;
  if (!b || !one) return c.json({ error: 'not found' }, 404);
  const script = door('bin', 'records', 'mimir.sh');
  if (!script) return c.json({ error: 'The well (bin/records/mimir.sh) is not on this machine.' }, 503);
  const line = episodeLine(b.name, one);
  // the user asked for this line by name, so the well's "is this worth keeping" gate is passed deliberately
  const r = await run('bash', [script, 'observe', line, '--tags', 'bilskirnir,conversation', '--source', 'bilskirnir', '--force'], 60_000);
  if (r.code !== 0) return c.json({ error: lastLine(r.err) || lastLine(r.out) || `the well exited ${r.code}` }, 502);
  return c.json({ ok: true, line, said: r.out.trim().slice(0, 600) });
});

conversationsApi.get('/:bot/:generation', (c) => {
  const b = own(c);
  const generation = Number(c.req.param('generation'));
  const rows = b && Number.isInteger(generation) ? conversationRows(b.id, generation) : [];
  return rows.length ? c.json({ generation, rows }) : c.json({ error: 'not found' }, 404);
});
