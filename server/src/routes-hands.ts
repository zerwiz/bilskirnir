import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { db } from './db.js';
import { requireUser, type AuthVars } from './lib/auth.js';
import { ymirRuntime } from './lib/ymir.js';
import { appendRow, emitBot, getRow, updateRow } from './store.js';
import { enqueue } from './agent/loop.js';

/**
 * /api/hands — the agent's hands (plan 259 §15.9 track D).
 *
 * Draft blocks: a draft the agent showed (tool draft_letter) is edited by the operator in place. His edit goes back to
 * the agent as his own words; an email is handed to the house's letters gate (Ymir's `desk.sh letter hand`), which
 * shows him the exact letter and sends it only on his yes. Nothing here sends anything.
 */
export const handsApi = new Hono<AuthVars>();
handsApi.use('*', requireUser);

const ownBot = (userId: string, id: string) => db.prepare('SELECT * FROM bots WHERE id=? AND user_id=?').get(id, userId) as any;

/** The draft card at this place in this conversation, if it is the house's own and still open. */
function draftAt(userId: string, botId: string, seq: number) {
  const bot = ownBot(userId, botId);
  if (!bot) return { error: 'not found', status: 404 as const };
  const row = getRow(bot.id, seq);
  if (!row || row.body.type !== 'card' || row.body.card !== 'draft' || !row.body.house) return { error: 'not a draft block', status: 400 as const };
  return { bot, row, card: row.body };
}

interface Edit { text?: string; subject?: string; to?: string }
const clean = (e: Edit, card: { text: string; subject?: string; to: string }) => ({
  text: typeof e.text === 'string' ? e.text.slice(0, 20000) : card.text,
  subject: typeof e.subject === 'string' ? e.subject.replace(/[\r\n]+/g, ' ').slice(0, 300) : card.subject,
  to: typeof e.to === 'string' ? e.to.replace(/[\r\n]+/g, ' ').slice(0, 300) : card.to,
});

/** His edit goes back to the agent as his words; the block keeps the edited text. */
handsApi.post('/drafts/:bot/:seq/edit', async (c) => {
  const d = draftAt(c.get('user').id, c.req.param('bot'), Number(c.req.param('seq')));
  if ('error' in d) return c.json({ error: d.error }, d.status);
  const e = clean(await c.req.json<Edit>().catch(() => ({})), d.card);
  if (!e.text.trim()) return c.json({ error: 'The draft is empty.' }, 400);
  updateRow(d.bot.id, d.row.seq, { ...d.card, ...e, status: 'edited' });
  const head = [d.card.channel === 'email' ? `To: ${e.to}` : `For: ${e.to}`, e.subject ? `Subject: ${e.subject}` : ''].filter(Boolean).join('\n');
  appendRow(d.bot.id, 'message', { type: 'message', role: 'user', text: `My edit of the draft:\n\n${head}\n\n${e.text}` });
  enqueue(d.bot.id, { type: 'user', text: `[He edited your draft. His words replace yours; continue from them. Do not send anything yourself.]\n<edited_draft>\n${head}\n\n${e.text}\n</edited_draft>` });
  emitBot(d.bot.id);
  return c.json({ ok: true });
});

/** The operator closes a draft without sending it. */
handsApi.post('/drafts/:bot/:seq/discard', (c) => {
  const d = draftAt(c.get('user').id, c.req.param('bot'), Number(c.req.param('seq')));
  if ('error' in d) return c.json({ error: d.error }, d.status);
  updateRow(d.bot.id, d.row.seq, { ...d.card, status: 'discarded' });
  return c.json({ ok: true });
});

/** Run the letters gate's hand verb. Exported for the tests, which stand a fake desk in its place. */
export function handToGate(letter: string): Promise<{ handed: boolean; said: string }> {
  const door = path.join(ymirRuntime(), 'bin', 'business', 'desk.sh');
  if (!fs.existsSync(door)) return Promise.resolve({ handed: false, said: `the letters gate is not here (${door} is missing)` });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bilskirnir-letter-'));
  const file = path.join(dir, 'draft.md');
  fs.writeFileSync(file, letter, { mode: 0o600 });
  return new Promise((resolve) => {
    execFile('bash', [door, 'letter', 'hand', file, 'bilskirnir'], { timeout: 120_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      fs.rmSync(dir, { recursive: true, force: true });
      const lines = `${stdout ?? ''}\n${stderr ?? ''}`.split('\n').map((l) => l.trim()).filter(Boolean);
      const handed = !err && lines.some((l) => /\bhanded\b/.test(l));
      const said = (handed ? lines.find((l) => /\bhanded\b/.test(l)) : lines[lines.length - 1]) ?? (err ? String(err.message) : 'no answer');
      resolve({ handed, said: said.replace(/^(letters\s+|[^:]{0,24}:\s*)/, '').replace(/\s{2,}/g, ' ').slice(0, 300) });
    });
  });
}

/** An email is handed to the letters gate, which shows him the exact letter and sends it only on his yes. */
handsApi.post('/drafts/:bot/:seq/hand', async (c) => {
  const d = draftAt(c.get('user').id, c.req.param('bot'), Number(c.req.param('seq')));
  if ('error' in d) return c.json({ error: d.error }, d.status);
  if (d.card.channel !== 'email') return c.json({ error: 'Only an email goes through the letters gate.' }, 400);
  if (d.card.status === 'handed') return c.json({ error: 'This draft was already handed to the letters gate.' }, 409);
  const e = clean(await c.req.json<Edit>().catch(() => ({})), d.card);
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(e.to.trim())) return c.json({ error: 'The To line needs one email address.' }, 400);
  if (!e.subject?.trim()) return c.json({ error: 'The letter needs a subject.' }, 400);
  if (!e.text.trim()) return c.json({ error: 'The letter is empty.' }, 400);
  const r = await handToGate(`To: ${e.to.trim()}\nSubject: ${e.subject.trim()}\n\n${e.text}\n`);
  updateRow(d.bot.id, d.row.seq, { ...d.card, ...e, status: r.handed ? 'handed' : d.card.status, gate: r.handed ? r.said : `Not handed: ${r.said}` });
  if (r.handed) enqueue(d.bot.id, { type: 'user', text: `[He handed your draft to the letters gate${e.text !== d.card.text ? ', with his edits' : ''}. It is shown to him there and sent only on his yes. Do not send it yourself.]` });
  return c.json({ ok: r.handed, said: r.said }, r.handed ? 200 : 502);
});
