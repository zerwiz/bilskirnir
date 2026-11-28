/**
 * One record (plan 396 rank 6): the home's to-do ledger, shown beside the hall's Errands. It is read from the door
 * that owns it (`bin/records/todo.sh list --json`, the board), else from the home's own list file, which is where the
 * voice writes on a seat with no board. Nothing is stored here and nothing is written.
 */
import fs from 'node:fs';
import path from 'node:path';
import { door, lastLine, run, ymirHome } from './lib/ymir.js';

export interface Todo { id: string; title: string; lane: string; due: string | null }
export interface TodoReport { status: 'ok' | 'silent'; source: 'board' | 'file' | null; todos: Todo[]; reason?: string; at: number }

const MAX = 200;

/** The open items of the home's to-do file: `- [ ] …` lines, each under its section heading. */
export function openItems(markdown: string): Todo[] {
  const out: Todo[] = [];
  let lane = '';
  markdown.split('\n').forEach((line, i) => {
    const head = /^#{1,6}\s+(.*)$/.exec(line);
    if (head) { lane = head[1].trim(); return; }
    const item = /^\s*[-*]\s+\[ \]\s+(.*\S)/.exec(line);
    if (item) out.push({ id: `line-${i + 1}`, title: item[1], lane, due: null });
  });
  return out;
}

async function fromBoard(): Promise<{ todos?: Todo[]; reason?: string }> {
  const script = door('bin', 'records', 'todo.sh');
  if (!script) return { reason: 'the to-do door (bin/records/todo.sh) is not on this machine' };
  const r = await run('bash', [script, 'list', '--json'], 45_000);
  try {
    const cards = JSON.parse(r.out).cards;
    if (r.code === 0 && Array.isArray(cards)) {
      return { todos: cards.filter((c: any) => String(c.state).toLowerCase() !== 'done').map((c: any) => ({ id: `card-${c.card}`, title: String(c.title), lane: String(c.state ?? ''), due: c.due ? String(c.due) : null })) };
    }
  } catch { /* not the board's answer */ }
  return { reason: r.timedOut ? 'the board did not answer in time' : lastLine(r.err) || lastLine(r.out) || `the to-do door exited ${r.code}` };
}

export async function todoReport(): Promise<TodoReport> {
  const board = await fromBoard();
  if (board.todos) return { status: 'ok', source: 'board', todos: board.todos.slice(0, MAX), at: Date.now() };
  try {
    const file = path.join(ymirHome(), 'life', 'personal', 'me', 'todo.md');
    return { status: 'ok', source: 'file', todos: openItems(fs.readFileSync(file, 'utf8')).slice(0, MAX), reason: board.reason, at: Date.now() };
  } catch {
    return { status: 'silent', source: null, todos: [], reason: board.reason, at: Date.now() };
  }
}
