/**
 * Your calls: every decision only the operator can make, in one list, read from where each one is recorded in the home.
 *
 *  - a `call[n]{…}` TOON table in the masterplan, a plan or a council audit (question, options, recommendation)
 *  - an open or doing row of a problem register ($YMIR_HOME/hodd/reports/problems/*.md) whose owner is the operator
 *  - an open decision of the ledger (state/D-*.decision, Ymir plan 388)
 *  - an item under a "For the Allfather" / "Questions for the Allfather" heading of a live plan or council audit
 *
 * An answer is written back to the call's own source (the row, the file's CHANGE LOG, or the ledger through
 * bin/agents/decision.sh), committed through bin/vault/home-sync.sh, and told to the arm with bin/voice/rodd-arm.sh.
 * Nothing about any person or machine is written here: it all comes from the home.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { door, lastLine, parseToon, run, ymirHome } from './lib/ymir.js';

export class CallError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 502 = 400) { super(message); }
}

export type CallKind = 'call' | 'register' | 'decision' | 'section';
export interface Call {
  id: string;
  kind: CallKind;
  question: string;
  options: string[];
  recommend: string;
  blocks: string;
  /** The file it comes from, relative to the home. */
  source: string;
  /** Where in that file, in words. */
  where: string;
  /** The machine whose arm owns it, when the source names one. */
  machine: string;
}

export interface Calls { calls: Call[]; unread: string[]; at: number }

const OPERATOR_OWNER = /^(the )?all-?father\b|^operator$/i;
const DONE_PLAN = /^\W*status\W*:?\W*(done|complete|closed|retired|superseded|shipped)\b/im;
const SECTION = /^(#{2,4})\s+.*\bfor (the )?all-?father\b/i;
const SETTLED = /~~|(\*\*|—\s*)(answered|decided|resolved|closed|done)\b/i;

const read = (file: string) => fs.readFileSync(file, 'utf8');
const rel = (file: string) => path.relative(ymirHome(), file);
/**
 * A home path spelled as the home's git tracks it. The home may reach a shelf through a symlink (`hodd -> private-hodd`
 * since the 2026-12-17 re-layout), and `git add` refuses a path beyond a symbolic link, so every path handed to the
 * home door is resolved through its real directory first. A path that cannot be resolved keeps its own spelling.
 */
export function tracked(file: string, home = ymirHome()): string {
  const abs = path.resolve(home, file);
  try {
    const out = path.relative(fs.realpathSync(home), path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs)));
    if (out && !out.startsWith('..') && !path.isAbsolute(out)) return out;
  } catch { /* a missing directory: nothing to resolve */ }
  return file;
}
const plain = (s: string) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
const short = (s: string) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);

function dirs(parent: string): string[] {
  try { return fs.readdirSync(parent, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(parent, d.name)); } catch { return []; }
}
function files(dir: string, keep: (name: string) => boolean): string[] {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile() && keep(f.name)).map((f) => path.join(dir, f.name)).sort(); } catch { return []; }
}

const planFiles = () => dirs(path.join(ymirHome(), 'svartalfaheim'))
  .flatMap((realm) => dirs(path.join(realm, 'projects')))
  .flatMap((project) => files(path.join(project, 'plans'), (n) => n.endsWith('.md') && n !== 'README.md'));
const auditFiles = () => files(path.join(ymirHome(), 'hodd', 'docs', 'audits'), (n) => n.endsWith('.md') && n.includes('council'));
const masterplan = () => path.join(ymirHome(), 'hodd', 'docs', 'masterplan.md');
const registerFiles = () => files(path.join(ymirHome(), 'hodd', 'reports', 'problems'), (n) => n.endsWith('.md'));

/** The id an answered section item or call row leaves behind in its file's CHANGE LOG. */
const marker = (id: string) => `[call:${id}]`;

// ── call tables ────────────────────────────────────────────────────────────────────────────────────

interface TableCall { call: Call; file: string; refs: string[]; open: boolean }

function tableCalls(file: string, text: string, unread: string[]): TableCall[] {
  if (!/^call\[[^\]]*\]\{/m.test(text)) return [];
  const parsed = parseToon(text);
  if (parsed.unread) unread.push(`${rel(file)}: ${parsed.unread} row(s) could not be read`);
  return (parsed.tables.call ?? []).filter((r) => r.id && r.question).map((r) => ({
    file,
    refs: (r.ref ?? '').split(';').map((x) => x.trim()).filter(Boolean),
    open: (r.state || 'open') === 'open',
    call: {
      id: r.id, kind: 'call' as const, question: r.question, options: (r.options ?? '').split('|').map((o) => o.trim()).filter(Boolean),
      recommend: r.recommend ?? '', blocks: r.blocks ?? '', source: rel(file), where: r.from || 'the list of open calls', machine: r.machine ?? '',
    },
  }));
}

// ── the problem register ───────────────────────────────────────────────────────────────────────────

function registerCalls(file: string, unread: string[]): Call[] {
  const parsed = parseToon(read(file));
  if (parsed.unread) unread.push(`${rel(file)}: ${parsed.unread} row(s) could not be read`);
  return (parsed.tables.row ?? [])
    .filter(hisOpenRow)
    .map((r) => ({
      id: r.id, kind: 'register' as const, question: r.what, options: [], recommend: '',
      blocks: r.plan && r.plan !== 'none' ? `plan ${r.plan}` : '', source: rel(file),
      where: `problem ${r.id}, found ${r.found} on ${r.where}`, machine: r.where ?? '',
    }));
}

// ── the decisions ledger (Ymir plan 388) ───────────────────────────────────────────────────────────

function decisionCalls(): Call[] {
  return files(path.join(ymirHome(), 'state'), (n) => /^D-\d{4,}\.decision$/.test(n)).flatMap((file) => {
    let asked: any = null;
    const blocks: string[] = [];
    for (const line of read(file).split('\n')) {
      try {
        const e = JSON.parse(line);
        if (e.event === 'asked') asked = e;
        if (e.event === 'answered') return [];
        blocks.push(...(e.blocks ?? []));
      } catch { /* a blank or torn line */ }
    }
    if (!asked?.question) return [];
    const id = path.basename(file, '.decision');
    return [{
      id, kind: 'decision' as const, question: String(asked.question), options: asked.recommend ? [String(asked.recommend)] : [],
      recommend: [asked.recommend, asked.why].filter(Boolean).join(' — '), blocks: [...new Set(blocks)].join(', '),
      source: rel(file), where: `decisions ledger ${id}${asked.by ? `, raised by ${asked.by}` : ''}`, machine: '',
    }];
  });
}

// ── "For the Allfather" sections ───────────────────────────────────────────────────────────────────

/** The numbered or bulleted items under each such heading, continuation lines joined. */
export function sectionItems(text: string): { heading: string; item: string }[] {
  const out: { heading: string; item: string }[] = [];
  let level = 0;
  let heading = '';
  let cur: string[] = [];
  const flush = () => { if (cur.length) out.push({ heading, item: cur.join(' ') }); cur = []; };
  for (const line of text.split('\n')) {
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      if (SECTION.test(line)) { level = h[1].length; heading = plain(h[2]); }
      else if (h[1].length <= level) level = 0;
      continue;
    }
    if (!level) continue;
    if (/^---+\s*$/.test(line)) { flush(); level = 0; continue; }
    const start = /^(?:\d+[.)]|[-*])\s+(.*)$/.exec(line);
    if (start) { flush(); cur = [start[1]]; }
    else if (cur.length && /^\s+\S/.test(line)) cur.push(line.trim());
    else flush();
  }
  flush();
  return out;
}

const recommendation = (s: string) =>
  /(?:\brecommended\b\s*[:—,]\s*|\b(?:i|we) (?:recommend|propose)\b:?\s*|\brecommendation\b\s*[:—]\s*)(.+)$/i.exec(s)?.[1] ?? '';

function sectionCalls(file: string, text: string): Call[] {
  if (DONE_PLAN.test(text.split('\n').slice(0, 30).join('\n'))) return [];
  return sectionItems(text).flatMap(({ heading, item }) => {
    if (SETTLED.test(item)) return [];
    const words = plain(item);
    const id = `S-${short(`${rel(file)}\n${words}`)}`;
    if (words.length < 8 || text.includes(marker(id))) return [];
    return [{
      id, kind: 'section' as const, question: words, options: [], recommend: recommendation(words), blocks: '',
      source: rel(file), where: heading, machine: '',
    }];
  });
}

// ── the list ───────────────────────────────────────────────────────────────────────────────────────

const RANK: Record<CallKind, number> = { call: 0, decision: 1, register: 2, section: 3 };

export function readCalls(): Calls {
  if (!fs.existsSync(ymirHome())) throw new CallError('The home is not on this machine, so your calls cannot be read.', 502);
  const unread: string[] = [];
  const tables: TableCall[] = [];
  const sections: Call[] = [];
  const planNo = (f: string) => Number(/^(\d+)/.exec(path.basename(f))?.[1] ?? 0);
  // newest first: the latest audit and the highest plan number
  const docs = [masterplan(), ...auditFiles().reverse(), ...planFiles().sort((a, b) => planNo(b) - planNo(a))];
  for (const file of docs) {
    let text: string;
    try { text = read(file); } catch { continue; }
    tables.push(...tableCalls(file, text, unread));
    if (file !== masterplan()) sections.push(...sectionCalls(file, text));
  }
  const registers = registerFiles().flatMap((f) => registerCalls(f, unread));
  // a table row speaks for what it names: a register id, or (sec:<file name>) a file's whole section
  const covered = new Set(tables.flatMap((t) => t.refs));
  const calls = [
    ...tables.filter((t) => t.open).map((t) => t.call),
    ...decisionCalls(),
    ...registers.filter((c) => !covered.has(c.id)),
    ...sections.filter((c) => !covered.has(`sec:${path.basename(c.source)}`)),
  ].sort((a, b) => RANK[a.kind] - RANK[b.kind]);
  return { calls, unread, at: Date.now() };
}

// ── the answer ─────────────────────────────────────────────────────────────────────────────────────

export interface Answered {
  id: string; answer: string;
  written: string[];
  shipped: boolean; shipNote: string;
  woke: boolean; wakeNote: string;
}

const cells = (line: string): string[] => JSON.parse(`[${line.trim()}]`);
const row = (values: string[]) => `  ${values.map((v) => JSON.stringify(v)).join(',')}`;

/** A register row still waiting on him. Ids can repeat in a register, so a write checks this too. */
const hisOpenRow = (r: Record<string, string>) => OPERATOR_OWNER.test(r.owner ?? '') && (r.state === 'open' || r.state === 'doing');

/** Rewrite one row of one TOON table: the first with this id that `when` accepts. Unknown cells are ignored. */
export function setRow(text: string, table: string, id: string, change: Record<string, string>, when: (r: Record<string, string>) => boolean = () => true): string | null {
  const lines = text.split('\n');
  let cols: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const head = new RegExp(`^${table}\\[[^\\]]*\\]\\{([^}]*)\\}:\\s*$`).exec(lines[i]);
    if (head) { cols = head[1].split(',').map((c) => c.trim()); continue; }
    if (!cols.length || !/^\s+"/.test(lines[i])) { if (!/^\s/.test(lines[i])) cols = []; continue; }
    let values: string[];
    try { values = cells(lines[i]).map(String); } catch { continue; }
    if (values[cols.indexOf('id')] !== id || !when(Object.fromEntries(cols.map((c, n) => [c, values[n] ?? ''])))) continue;
    lines[i] = row(cols.map((c, n) => change[c] ?? values[n] ?? ''));
    return lines.join('\n');
  }
  return null;
}

/** The file's CHANGE LOG gains one line at its end; a file without one gets the heading. */
export function addToLog(text: string, line: string): string {
  const body = text.replace(/\s*$/, '');
  const heads = [...body.matchAll(/^##\s+(.*)$/gm)];
  const log = heads.findIndex((h) => /^change ?log\b/i.test(h[1]));
  if (log < 0) return `${body}\n\n## CHANGE LOG\n\n${line}\n`;
  if (log === heads.length - 1) return `${body}\n${line}\n`;
  const next = heads[log + 1].index!;
  return `${body.slice(0, next).replace(/\s*$/, '')}\n${line}\n\n${body.slice(next)}\n`;
}

const TAP = 'Bilskirnir’s Your calls';

/** The files of one call, rewritten. Returns the paths that changed. */
function writeBack(call: Call, answer: string, day: string): string[] {
  const line = (file: string, extra = '') =>
    `- **${day}** — ${marker(call.id)} the Allfather answered by a tap on ${TAP}: “${clip(call.question, 120)}” → **${answer}**${extra}`;
  const home = ymirHome();
  const file = path.join(home, call.source);
  const before = read(file);
  if (call.kind === 'section') {
    fs.writeFileSync(file, addToLog(before, line(file)));
    return [call.source];
  }
  if (call.kind === 'register') {
    // answered is not fixed: the row leaves his list and becomes the machine's work
    const next = setRow(before, 'row', call.id, { state: 'doing', owner: call.machine || 'the arm' }, hisOpenRow);
    if (!next) throw new CallError(`Row ${call.id} is no longer in ${call.source}.`, 404);
    fs.writeFileSync(file, addToLog(next, line(file)));
    return [call.source];
  }
  const next = setRow(before, 'call', call.id, { state: 'answered', answer });
  if (!next) throw new CallError(`Call ${call.id} is no longer in ${call.source}.`, 404);
  fs.writeFileSync(file, addToLog(next, line(file)));
  const written = [call.source];
  // the register rows this call speaks for hear the same answer
  const refs = (parseToon(before).tables.call ?? []).find((r) => r.id === call.id)?.ref?.split(';').map((x) => x.trim()) ?? [];
  for (const register of registerFiles()) {
    let text = read(register);
    let changed = false;
    for (const r of parseToon(text).tables.row ?? []) {
      if (!refs.includes(r.id) || !hisOpenRow(r)) continue;
      const out = setRow(text, 'row', r.id, { state: 'doing', owner: r.where || 'the arm' }, hisOpenRow);
      if (out) { text = addToLog(out, line(register, ` (row ${r.id})`)); changed = true; }
    }
    if (changed) { fs.writeFileSync(register, text); written.push(rel(register)); }
  }
  return written;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Tell the arm that owns it: this machine's arm always, and the source's machine when it is another one. */
async function wake(call: Call, answer: string, written: string[]): Promise<{ woke: boolean; wakeNote: string }> {
  const script = door('bin', 'voice', 'rodd-arm.sh');
  if (!script) return { woke: false, wakeNote: 'The arm door (bin/voice/rodd-arm.sh) is not in this machine’s Ymir runtime.' };
  const text = `Your calls: ${call.id} “${clip(call.question, 140)}” answered: ${answer} (written to ${written.join(', ')})`;
  const r = await run('bash', [script, 'tell', '--from', `the Allfather, by a tap on ${TAP}`, text], 30_000);
  const notes = [r.code === 0 ? 'The arm on this machine was told.' : `The arm here was not told: ${lastLine(r.err) || lastLine(r.out) || `exit ${r.code}`}.`];
  let woke = r.code === 0;
  const send = door('bin', 'fleet', 'arm-send.sh');
  let hosts: string[] = [];
  try { hosts = Object.keys(JSON.parse(read(path.join(ymirHome(), 'hodd', 'data', 'fleet.json'))).hosts ?? {}); } catch { /* no registry, no second road */ }
  if (send && call.machine && call.machine !== os.hostname().split('.')[0] && hosts.includes(call.machine)) {
    const s = await run('bash', [send, call.machine, text], 200_000);
    notes.push(s.code === 0 ? `Handed to the arm on ${call.machine}.` : `The arm on ${call.machine} was not reached: ${lastLine(s.err) || `exit ${s.code}`}.`);
    woke ||= s.code === 0;
  }
  return { woke, wakeNote: notes.join(' ') };
}

async function sync(args: string[]): Promise<{ ok: boolean; note: string } | null> {
  const script = door('bin', 'vault', 'home-sync.sh');
  if (!script || !fs.existsSync(path.join(ymirHome(), '.git'))) return null;
  const r = await run('bash', [script, ...args], 180_000, { YMIR_HOME: ymirHome() });
  return { ok: r.code === 0, note: r.code === 0 ? '' : lastLine(r.err) || lastLine(r.out) || `exit ${r.code}` };
}

let line: Promise<unknown> = Promise.resolve();

/** One answer at a time: two taps never edit the same file at once. */
export function answerCall(id: string, given: string): Promise<Answered> {
  const next = line.then(() => answerNow(id, given));
  line = next.catch(() => {});
  return next;
}

async function answerNow(id: string, given: string): Promise<Answered> {
  const answer = given.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!answer) throw new CallError('Choose an option or write your answer.');
  if (answer.length > 600) throw new CallError('Keep the answer under 600 characters.');
  const find = () => {
    const call = readCalls().calls.find((c) => c.id === id);
    if (!call) throw new CallError('That call is no longer open. Reload the list.', 404);
    return call;
  };
  let call = find();
  const day = new Date().toISOString().slice(0, 10);

  if (call.kind === 'decision') {
    const script = door('bin', 'agents', 'decision.sh');
    if (!script) throw new CallError('The decisions door (bin/agents/decision.sh) is not in this machine’s Ymir runtime.', 502);
    const r = await run('bash', [script, 'answer', call.id, answer, '--word', `a tap on ${TAP}, ${day}`], 120_000, { YMIR_HOME: ymirHome() });
    if (r.code !== 0) throw new CallError(lastLine(r.err) || lastLine(r.out) || `the decisions door exited ${r.code}`, 502);
    return { id, answer, written: [`state/decisions/${id}.decision`], shipped: true, shipNote: 'Recorded in the decisions ledger.', ...(await wake(call, answer, [`decision ${id}`])) };
  }

  const begun = await sync(['begin']);
  if (begun && !begun.ok) throw new CallError(`The home could not be brought up to date, so nothing was written: ${begun.note}`, 502);
  call = find(); // the pull may have changed it
  const written = writeBack(call, answer, day).map((file) => tracked(file));
  const shipped = begun ? await sync(['ship', `calls: ${call.id} answered from Bilskirnir`, ...written]) : null;
  return {
    id, answer, written,
    shipped: !!shipped?.ok,
    shipNote: shipped ? (shipped.ok ? 'Committed and pushed.' : `Written in the home, not yet pushed: ${shipped.note}`) : 'Written in the home. No home-sync door here, so it was not committed.',
    ...(await wake(call, answer, written)),
  };
}

// ── in words, for an agent ─────────────────────────────────────────────────────────────────────────

/** What `my_calls` answers: the decisions first, then how many older questions wait in the plans. Read-only. */
export function describeCalls(): string {
  let found: Calls;
  try { found = readCalls(); } catch (e: any) { return `Your calls could not be read: ${e?.message ?? e}`; }
  const first = found.calls.filter((c) => c.kind !== 'section');
  const older = found.calls.length - first.length;
  if (!found.calls.length) return 'Nothing is waiting on you.';
  const out = [`${first.length} call(s) wait on you${older ? `, and ${older} older question(s) in the plans` : ''}.`];
  for (const c of first.slice(0, 25)) {
    out.push(`- ${c.id}: ${clip(c.question, 200)}${c.options.length ? ` Options: ${c.options.join(' / ')}.` : ''}${c.recommend ? ` Recommended: ${clip(c.recommend, 200)}` : ''}${c.blocks ? ` Blocks: ${clip(c.blocks, 100)}.` : ''}`);
  }
  if (first.length > 25) out.push(`- and ${first.length - 25} more on the Your calls page.`);
  if (found.unread.length) out.push(`Could not read: ${found.unread.join('; ')}.`);
  out.push('Answering is done on the Your calls page; this reading changes nothing.');
  return out.join('\n');
}
