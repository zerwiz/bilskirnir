/**
 * The fleet, in words an agent can say (plan 419): the Fleet board's reading (fleet-board.ts) turned into a short
 * report for the `fleet_status` tool and into one line for an agent's standing context. Read-only: nothing here tells,
 * steers or starts anything.
 */
import { board } from './fleet-board.js';
import { db } from './db.js';
import { door } from './lib/ymir.js';

/** What the board door prints (`bin/fleet/room.sh board --json`), as far as the report reads it. */
interface FleetMachineDoc {
  host: string; reachable: boolean; error: string | null; state: 'room' | 'hold' | 'unknown'; reasons: string[];
  workers: number | null; cores?: number; load?: { '5m': number } | null; memory?: { available_mb: number | null } | null;
  gpus?: { use_pct: number | null; mem_used_mb: number | null; mem_total_mb: number | null }[] | null;
}
interface FleetClaimDoc {
  key: string; role: string | null; state: 'held' | 'stale' | 'done' | 'released'; machine: string | null; errand: string | null;
  agent: string | null; task: string | null; progress: string | null; pct: string | null; waiting: string | null;
}
interface FleetBoardDoc { generated_at: string; machines: FleetMachineDoc[]; claims?: FleetClaimDoc[] }

/** How long the standing line is kept before the door is asked again. */
const lineTtl = () => Number(process.env.BILSKIRNIR_FLEET_LINE_MS) || 5 * 60_000;
/** How long a turn waits for the very first reading; after that the line says it is still coming. */
const FIRST_WAIT_MS = 4_000;
const TASKS_PER_MACHINE = 4;

const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const inHand = (c: FleetClaimDoc) => c.state === 'held' || c.state === 'stale';
const onMachine = (c: FleetClaimDoc, m: FleetMachineDoc) => (c.machine ?? '').toLowerCase() === m.host.toLowerCase();
/** A claim whose "waiting for" names the person rather than a test, a build or another agent. */
const onOperator = (c: FleetClaimDoc, name: string) =>
  inHand(c) && !!c.waiting && new RegExp(`all-?father|operator|\\byour? \\b|\\bseal\\b|approval${name ? `|\\b${name.replace(/[^\p{L}\p{N}]/gu, '')}\\b` : ''}`, 'iu').test(c.waiting);

/** The cards of this user's agents that are still unanswered in the hall: these wait on them by definition. */
function hallCards(userId: string): string[] {
  const rows = db.prepare(`SELECT r.body body, b.name name FROM rows r JOIN bots b ON b.id=r.bot_id AND b.generation=r.generation
    WHERE b.user_id=? AND r.kind='card' AND json_extract(r.body,'$.status')='pending' ORDER BY r.created_at DESC LIMIT 8`).all(userId) as { body: string; name: string }[];
  return rows.map((r) => {
    const b = JSON.parse(r.body);
    const what = b.card === 'approval' ? b.title : b.card === 'question' ? b.question : b.card === 'connect' ? `connect ${b.toolkitName}` : 'review a draft';
    return `${r.name} asks: ${clip(String(what), 120)}`;
  });
}

const firstName = (userId: string) => String((db.prepare('SELECT name FROM users WHERE id=?').get(userId) as any)?.name ?? '').split(/\s+/)[0];

function room(m: FleetMachineDoc): string {
  const bits: string[] = [];
  if (m.load && m.cores) bits.push(`load ${Math.round(m.load['5m'])} of ${m.cores} cores`);
  if (m.memory?.available_mb != null) bits.push(`${Math.round(m.memory.available_mb / 1024)} GB memory free`);
  for (const g of m.gpus ?? []) {
    const mem = g.mem_used_mb != null && g.mem_total_mb ? `, ${Math.round(g.mem_used_mb / 1024)} of ${Math.round(g.mem_total_mb / 1024)} GB` : '';
    if (g.use_pct != null || mem) bits.push(`GPU ${g.use_pct != null ? `${Math.round(g.use_pct)} percent busy` : 'in use'}${mem}`);
  }
  return bits.join(', ') || 'nothing measured';
}

function task(c: FleetClaimDoc): string {
  const who = c.agent || c.errand || c.role || 'an agent';
  const what = clip(c.task || c.errand || c.key || 'an unnamed task', 100);
  const how = [c.pct ? `${String(c.pct).replace(/%$/, '')} percent` : '', c.progress ? clip(c.progress, 80) : ''].filter(Boolean).join(', ');
  return `- ${who} on "${what}"${how ? `: ${how}` : ''}${c.waiting ? `; waiting for ${clip(c.waiting, 80)}` : ''}${c.state === 'stale' ? ' (gone quiet)' : ''}`;
}

/** The whole report: a headline, each machine, then what waits on the person. */
export function describeFleet(doc: FleetBoardDoc, userId: string): string {
  const name = firstName(userId);
  const claims = doc.claims ?? [];
  const out: string[] = [summaryLine(doc, userId)];
  const age = Math.round((Date.now() - Date.parse(doc.generated_at)) / 60_000);
  if (age >= 2) out.push(`Measured ${age} minutes ago.`);

  for (const m of doc.machines) {
    if (!m.reachable) {
      out.push(`\n${m.host}: silent — ${m.error || 'no answer'}.`);
    } else {
      out.push(`\n${m.host}: up${m.state === 'hold' ? `, holding new work because ${m.reasons.join(' and ')}` : ''}. ${room(m)}.`);
    }
    const here = claims.filter((c) => inHand(c) && onMachine(c, m));
    out.push(...here.slice(0, TASKS_PER_MACHINE).map(task));
    if (here.length > TASKS_PER_MACHINE) out.push(`- and ${many(here.length - TASKS_PER_MACHINE, 'more task')}`);
    if (m.reachable && !here.length) out.push(m.workers ? `- ${many(m.workers, 'worker')} running, none with a task on the board` : '- no agent work on the board');
  }

  const elsewhere = claims.filter((c) => inHand(c) && !doc.machines.some((m) => onMachine(c, m)));
  if (elsewhere.length) out.push(`\nOn no measured machine:`, ...elsewhere.slice(0, TASKS_PER_MACHINE).map(task));
  const done = claims.filter((c) => c.state === 'done').length;
  if (done) out.push(`\nFinished in the last day: ${many(done, 'task')}.`);

  const waiting = [...hallCards(userId), ...claims.filter((c) => onOperator(c, name)).map((c) => `${c.agent || c.errand || c.key}: ${clip(c.waiting!, 120)}`)];
  out.push(waiting.length ? `\nWaiting on ${name || 'the user'}:\n${waiting.map((w) => `- ${w}`).join('\n')}` : `\nNothing is waiting on ${name || 'the user'}.`);
  return out.join('\n');
}

/** One line. No times, loads or ages: it sits in a system prompt, and should change only when the fleet does. */
export function summaryLine(doc: FleetBoardDoc, userId: string): string {
  const name = firstName(userId) || 'the user';
  const silent = doc.machines.filter((m) => !m.reachable).map((m) => m.host);
  const holding = doc.machines.filter((m) => m.reachable && m.state === 'hold').map((m) => m.host);
  const claims = doc.claims ?? [];
  const waiting = hallCards(userId).length + claims.filter((c) => onOperator(c, firstName(userId))).length;
  return [
    `Fleet: ${doc.machines.length - silent.length} of ${many(doc.machines.length, 'machine')} up`,
    silent.length ? `${silent.join(', ')} silent` : '',
    holding.length ? `${holding.join(', ')} holding new work` : '',
    `${many(claims.filter(inHand).length, 'task')} in hand`,
    waiting ? `${many(waiting, 'thing')} waiting on ${name}` : `nothing waiting on ${name}`,
  ].filter(Boolean).join('; ') + '.';
}

let kept: { at: number; doc: FleetBoardDoc | null; why: string } | null = null;
let asking: Promise<void> | null = null;

function refresh(fresh = false): Promise<void> {
  asking ??= board(fresh)
    .then((doc) => { kept = { at: Date.now(), doc: doc as FleetBoardDoc, why: '' }; })
    // a failed reading keeps the last good one; with none, the reason is what gets said
    .catch((e: any) => { kept = { at: Date.now(), doc: kept?.doc ?? null, why: String(e?.message ?? e) }; })
    .finally(() => { asking = null; });
  return asking;
}

/** The standing line, at most a few minutes old. Never holds a turn for more than a few seconds. */
export async function fleetLine(userId: string): Promise<string> {
  if (!door('bin', 'fleet', 'room.sh')) return 'Fleet: this machine has no board door yet, so the fleet cannot be read from here.';
  if (!kept || Date.now() - kept.at > lineTtl()) {
    const reading = refresh();
    if (!kept) await Promise.race([reading, new Promise((r) => setTimeout(r, FIRST_WAIT_MS).unref())]);
  }
  if (kept?.doc) return summaryLine(kept.doc, userId);
  return kept ? `Fleet: it could not be read (${clip(kept.why, 160)}).` : 'Fleet: still being measured; call fleet_status.';
}

/** What `fleet_status` answers: the board as it stands (the door itself keeps a reading for a minute). */
export async function fleetStatus(userId: string): Promise<string> {
  try {
    const doc = (await board(false)) as FleetBoardDoc;
    kept = { at: Date.now(), doc, why: '' };
    return describeFleet(doc, userId);
  } catch (e: any) {
    return `The fleet could not be read: ${String(e?.message ?? e)}`;
  }
}
