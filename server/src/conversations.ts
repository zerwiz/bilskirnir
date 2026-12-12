/**
 * Past conversations (plan 396 rank 7). "New conversation" raises an agent's generation and keeps the old rows; this
 * reads them: the list, one conversation, and a search through the words. Read-only.
 */
import { db } from './db.js';
import type { Row, RowBody } from './types.js';

export interface Conversation { generation: number; current: boolean; messages: number; startedAt: number; lastAt: number; opening: string }
export interface Hit { generation: number; current: boolean; seq: number; role: 'user' | 'assistant'; snippet: string; at: number }

const body = (s: string): RowBody | null => { try { return JSON.parse(s) as RowBody; } catch { return null; } };

export const thinkingOff = (botId: string, generation: number): boolean =>
  !!(db.prepare('SELECT thinking_off FROM conversation_settings WHERE bot_id=? AND generation=?').get(botId, generation) as any)?.thinking_off;

export function setThinkingOff(botId: string, generation: number, off: boolean) {
  db.prepare('INSERT INTO conversation_settings(bot_id,generation,thinking_off) VALUES (?,?,?) ON CONFLICT(bot_id,generation) DO UPDATE SET thinking_off=excluded.thinking_off')
    .run(botId, generation, off ? 1 : 0);
}

/** The model this conversation runs on, when it has one of its own (plan 259 §15.7). */
export function conversationModel(botId: string, generation: number): { provider: string; model: string } | null {
  const r = db.prepare('SELECT provider, model FROM conversation_settings WHERE bot_id=? AND generation=?').get(botId, generation) as any;
  return r?.provider && r?.model ? { provider: r.provider, model: r.model } : null;
}

export function setConversationModel(botId: string, generation: number, choice: { provider: string; model: string } | null) {
  db.prepare(`INSERT INTO conversation_settings(bot_id,generation,provider,model) VALUES (?,?,?,?)
    ON CONFLICT(bot_id,generation) DO UPDATE SET provider=excluded.provider, model=excluded.model`)
    .run(botId, generation, choice?.provider ?? null, choice?.model ?? null);
}

/** The run's `reasoning` setting: off for this conversation, else the agent's effort. Hermes reads it nested. */
export const reasoningFor = (botId: string, generation: number, effort: string | null) =>
  (thinkingOff(botId, generation) ? { enabled: false } : { effort: effort ?? 'medium' });

/** One conversation as a Markdown file: what was said, and the steps by name. Tool arguments and results stay in the hall. */
export function exportMarkdown(agent: string, rows: Row[]): string {
  const at = (t: number) => new Date(t).toISOString().replace('T', ' ').slice(0, 16);
  const out = [`# Conversation with ${agent}`, '', `${at(rows[0].createdAt)} to ${at(rows[rows.length - 1].createdAt)} (UTC)`, ''];
  for (const r of rows) {
    const b = r.body;
    if (b.type === 'message' && b.text.trim()) out.push(`## ${b.role === 'user' ? b.from?.name ?? 'You' : agent} · ${at(r.createdAt)}`, '', b.text.trim(), '');
    else if (b.type === 'tool-call') out.push(`- ${b.label} (${b.status})`, '');
    else if (b.type === 'notice' || b.type === 'event') out.push(`> ${b.text.replace(/\n/g, '\n> ')}`, '');
    else if (b.type === 'card' && b.card === 'approval') out.push(`> Approval: ${b.title} (${b.status})`, '');
    else if (b.type === 'card' && b.card === 'question') out.push(`> Question: ${b.question}${b.answer ? ` Answer: ${b.answer}` : ''}`, '');
  }
  return out.join('\n');
}

/** The one line the well is given about a conversation. */
export function episodeLine(agent: string, c: Conversation): string {
  return `Conversation with ${agent} in Bilskirnir on ${new Date(c.startedAt).toISOString().slice(0, 10)}, ${c.messages} messages, opened with: ${c.opening || '(no words)'}`;
}

/** Every conversation of this agent that holds anything, the latest first. */
export function conversations(botId: string, current: number): Conversation[] {
  const groups = db.prepare(
    "SELECT generation, SUM(kind='message') n, MIN(created_at) a, MAX(created_at) z FROM rows WHERE bot_id=? GROUP BY generation ORDER BY z DESC",
  ).all(botId) as { generation: number; n: number; a: number; z: number }[];
  const first = db.prepare("SELECT body FROM rows WHERE bot_id=? AND generation=? AND kind='message' ORDER BY seq ASC LIMIT 20");
  return groups.map((g) => {
    const said = (first.all(botId, g.generation) as { body: string }[]).map((r) => body(r.body)).find((b) => b?.type === 'message' && b.text.trim());
    return { generation: g.generation, current: g.generation === current, messages: g.n, startedAt: g.a, lastAt: g.z, opening: said?.type === 'message' ? said.text.replace(/\s+/g, ' ').trim().slice(0, 140) : '' };
  });
}

/** All the rows of one conversation, in order; empty when there is no such conversation. */
export function conversationRows(botId: string, generation: number): Row[] {
  return (db.prepare('SELECT * FROM rows WHERE bot_id=? AND generation=? ORDER BY seq ASC').all(botId, generation) as any[]).map((r) => ({
    botId: r.bot_id, generation: r.generation, seq: r.seq, updatedSeq: r.updated_seq, kind: r.kind, body: JSON.parse(r.body), createdAt: r.created_at,
  }));
}

/** What was said that holds the words, the latest first. */
export function searchConversations(botId: string, current: number, query: string, limit = 50): Hit[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [];
  const hits: Hit[] = [];
  const rows = db.prepare("SELECT generation, seq, body, created_at FROM rows WHERE bot_id=? AND kind='message' ORDER BY created_at DESC, seq DESC").iterate(botId) as Iterable<any>;
  for (const r of rows) {
    const b = body(r.body);
    if (b?.type !== 'message') continue;
    const text = b.text.replace(/\s+/g, ' ');
    const at = text.toLocaleLowerCase().indexOf(q);
    if (at < 0) continue;
    const from = Math.max(0, at - 60);
    hits.push({ generation: r.generation, current: r.generation === current, seq: r.seq, role: b.role, snippet: `${from ? '…' : ''}${text.slice(from, at + q.length + 80)}`, at: r.created_at });
    if (hits.length >= limit) break;
  }
  return hits;
}

/**
 * For the Library's search (plan 259 §15.16, rank 7): the conversations of this agent that hold every word, in one
 * message, one hit per conversation (its newest such message), the latest conversation first. Read-only.
 */
export function conversationsHolding(botId: string, current: number, words: string[], limit = 20): Hit[] {
  const ws = words.map((w) => w.toLocaleLowerCase()).filter(Boolean);
  if (!ws.length) return [];
  const seen = new Set<number>();
  const hits: Hit[] = [];
  const rows = db.prepare("SELECT generation, seq, body, created_at FROM rows WHERE bot_id=? AND kind='message' ORDER BY created_at DESC, seq DESC").iterate(botId) as Iterable<any>;
  for (const r of rows) {
    if (seen.has(r.generation)) continue;
    const b = body(r.body);
    if (b?.type !== 'message') continue;
    const text = b.text.replace(/\s+/g, ' ');
    const low = text.toLocaleLowerCase();
    if (!ws.every((w) => low.includes(w))) continue;
    seen.add(r.generation);
    const at = low.indexOf(ws[0]);
    const from = Math.max(0, at - 60);
    hits.push({ generation: r.generation, current: r.generation === current, seq: r.seq, role: b.role, snippet: `${from ? '…' : ''}${text.slice(from, at + ws[0].length + 100)}`, at: r.created_at });
    if (hits.length >= limit) break;
  }
  return hits;
}
