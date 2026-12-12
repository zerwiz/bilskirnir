/**
 * See the house (plan 396 rank 2): the seats on this machine and who holds the arm, read from the two doors that own
 * those facts (`bin/seat/seats.sh brief`, `bin/voice/rodd-arm.sh who`). Read-only, and no copy is kept.
 */
import { door, lastLine, parseToon, run } from './lib/ymir.js';

export interface Seat { pane: string; agent: string; status: string; cwd: string }
export interface Lane { lane: string; state: string; name: string; started: string; running: string }
export interface HallReport {
  seats: { status: 'ok' | 'silent'; reason?: string; rows: Seat[]; unread: number };
  arm: { status: 'held' | 'vacant' | 'silent'; reason?: string; holder?: Record<string, string> };
  /** The heavy lanes (plan 259 §15.14): how many this machine carries, and who holds each. */
  lanes: { status: 'ok' | 'silent'; reason?: string; count?: string; source?: string; rows: Lane[] };
  /** The model catalogue (plan 259 §15.14): each provider this machine can reach, and how many models it serves. */
  models: { status: 'ok' | 'silent'; reason?: string; providers: { provider: string; models: string }[] };
  at: number;
}

/** What of the arm's row the page may show. Its state folder, queue and room paths stay on the server. */
const ARM_FIELDS = ['seat', 'role', 'charter', 'host', 'fleetrole', 'pin', 'behind', 'heartbeat_age_s'];

async function readSeats(): Promise<HallReport['seats']> {
  const script = door('bin', 'seat', 'seats.sh');
  if (!script) return { status: 'silent', reason: 'the seats door (bin/seat/seats.sh) is not on this machine', rows: [], unread: 0 };
  const r = await run('bash', [script, 'brief']);
  const { tables, unread } = parseToon(r.out);
  if (r.code !== 0 || !tables.panes) {
    // the door's own words when no pane backend answers
    const word = /^seats\[\d+\]\{[^}]*\}:\s*"?([^"\n]+)/m.exec(r.out)?.[1];
    return { status: 'silent', reason: r.timedOut ? 'the seats door did not answer in time' : word || lastLine(r.err) || `the seats door exited ${r.code}`, rows: [], unread };
  }
  return { status: 'ok', unread, rows: tables.panes.map((p) => ({ pane: p.id, agent: p.agent, status: p.status, cwd: p.cwd })) };
}

async function readArm(): Promise<HallReport['arm']> {
  const script = door('bin', 'voice', 'rodd-arm.sh');
  if (!script) return { status: 'silent', reason: 'the arm door (bin/voice/rodd-arm.sh) is not on this machine' };
  const r = await run('bash', [script, 'who']);
  if (r.code === 3) return { status: 'vacant', reason: lastLine(r.err) || 'no arm is held' };
  const { tables } = parseToon(r.out);
  const row = (tables.helm ?? tables['rodd-arm'])?.[0];
  if (r.code !== 0 || !row) return { status: 'silent', reason: r.timedOut ? 'the arm door did not answer in time' : lastLine(r.err) || `the arm door exited ${r.code}` };
  return { status: 'held', holder: Object.fromEntries(ARM_FIELDS.filter((k) => row[k]).map((k) => [k, row[k]])) };
}

async function readLanes(): Promise<HallReport['lanes']> {
  const script = door('bin', 'heavy-slot.sh');
  if (!script) return { status: 'silent', reason: 'the heavy lanes door (bin/heavy-slot.sh) is not on this machine', rows: [] };
  const r = await run('bash', [script, 'status']);
  const { tables } = parseToon(r.out);
  if (r.code !== 0 || !tables.lane) return { status: 'silent', reason: r.timedOut ? 'the heavy lanes door did not answer in time' : lastLine(r.err) || `the heavy lanes door exited ${r.code}`, rows: [] };
  // the lock's path stays on the server
  return { status: 'ok', count: tables.lanes?.[0]?.count, source: tables.lanes?.[0]?.source,
    rows: tables.lane.map((l) => ({ lane: l.lane, state: l.state, name: l.name, started: l.started, running: l.running })) };
}

async function readModels(): Promise<HallReport['models']> {
  const script = door('bin', 'model', 'catalog.sh');
  if (!script) return { status: 'silent', reason: 'the model catalogue (bin/model/catalog.sh) is not on this machine', providers: [] };
  const r = await run('bash', [script, '--providers'], 30_000);
  const { tables } = parseToon(r.out);
  if (r.code !== 0 || !tables.providers) return { status: 'silent', reason: r.timedOut ? 'the model catalogue did not answer in time' : lastLine(r.err) || `the model catalogue exited ${r.code}`, providers: [] };
  return { status: 'ok', providers: tables.providers.map((p) => ({ provider: p.provider, models: p.models })) };
}

export async function hallReport(): Promise<HallReport> {
  const [seats, arm, lanes, models] = await Promise.all([readSeats(), readArm(), readLanes(), readModels()]);
  return { seats, arm, lanes, models, at: Date.now() };
}
