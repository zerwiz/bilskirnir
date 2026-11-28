/**
 * Past conversations (plan 396 rank 7). "New conversation" raises an agent's generation and keeps the old rows; this
 * reads them: the list, one conversation, and a search through the words. Read-only.
 */
import { db } from './db.js';
import type { Row, RowBody } from './types.js';

export interface Conversation { generation: number; current: boolean; messages: number; startedAt: number; lastAt: number; opening: string }
export interface Hit { generation: number; current: boolean; seq: number; role: 'user' | 'assistant'; snippet: string; at: number }

const body = (s: string): RowBody | null => { try { return JSON.parse(s) as RowBody; } catch { return null; } };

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
