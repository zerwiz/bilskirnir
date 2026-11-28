import { Hono } from 'hono';
import type { Context } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { getBotRow } from './store.js';
import { conversationRows, conversations, searchConversations } from './conversations.js';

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

conversationsApi.get('/:bot/:generation', (c) => {
  const b = own(c);
  const generation = Number(c.req.param('generation'));
  const rows = b && Number.isInteger(generation) ? conversationRows(b.id, generation) : [];
  return rows.length ? c.json({ generation, rows }) : c.json({ error: 'not found' }, 404);
});
