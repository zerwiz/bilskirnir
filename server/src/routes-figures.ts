import { Hono } from 'hono';
import { requireUser, type AuthVars } from './lib/auth.js';
import { getBotRow } from './store.js';
import { OrderError, checkOrder, roster, sendOutCard, spawnFigure } from './figures.js';
import { requestApproval, sayNotice } from './agent/loop.js';

/** /api/figures: the roster, and sending one out through an approval card in an agent's room. */
export const figuresApi = new Hono<AuthVars>();
figuresApi.use('*', requireUser);

figuresApi.get('/', async (c) => {
  try { return c.json(await roster()); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, e instanceof OrderError ? 503 : 500); }
});

figuresApi.post('/send', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json().catch(() => ({}));
  const bot = getBotRow(String(body.botId ?? ''));
  if (!bot || bot.user_id !== userId || bot.kind === 'room') return c.json({ error: 'choose the agent whose room the card goes to' }, 400);
  let order;
  try { order = await checkOrder(body); }
  catch (e: any) { return c.json({ error: e?.message ?? String(e) }, e instanceof OrderError ? 400 : 500); }
  // The card is in the room when this returns; the start itself waits for the tap.
  void requestApproval({ userId, botId: bot.id }, sendOutCard(order), { figure: order.figure.name, project: order.project || 'the house’s own repository', model: order.model || `the figure’s own${order.figure.model ? ` (${order.figure.model})` : ''}`, task: order.task }, null)
    .then(async (decision) => {
      if (decision !== 'allow') return;
      const sent = await spawnFigure(order);
      sayNotice(bot.id, `${order.figure.name} ${sent.ok ? 'was sent out.' : 'was not sent out.'}\n${sent.record}`, sent.ok ? 'info' : 'error');
    })
    .catch((e) => sayNotice(bot.id, `${order.figure.name} was not sent out: ${e?.message ?? e}`, 'error'));
  return c.json({ ok: true, awaiting: bot.id });
});
