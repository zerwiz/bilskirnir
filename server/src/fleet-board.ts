/**
 * The fleet board (plan 419 parts 7 and 8): every machine's room and every agent's claim, and one line to every agent.
 *
 * The data doors are Ymir's: `bin/fleet/room.sh board --json` (each machine measured over its road, the claims ledger
 * read from the home) and `bin/fleet/tell-all.sh` (herdr panes through eindri-send, Cloudroom threads through
 * `room-cli thread tell`, a machine whose panes cannot be listed through its arm holder). The hall adds no second road,
 * and no machine name is written here: the machines come from the home's fleet registry, read by the door.
 */
import { door, lastLine, run } from './lib/ymir.js';

/** Something the user can put right; the message is shown to them. */
export class BoardError extends Error {}

export const VERBS = ['stop', 'pause', 'resume', 'report', 'say'] as const;
export type Verb = (typeof VERBS)[number];
const SAFE_HOST = /^[A-Za-z0-9._-]{1,64}$/;

export async function board(fresh: boolean): Promise<unknown> {
  const script = door('bin', 'fleet', 'room.sh');
  if (!script) throw new BoardError('The board door (bin/fleet/room.sh) is not in this machine’s Ymir runtime yet.');
  const r = await run('bash', [script, 'board', '--json', ...(fresh ? ['--fresh'] : [])], 60_000);
  if (r.code !== 0) throw new BoardError(lastLine(r.err) || `the board door exited ${r.code}`);
  try { return { ...JSON.parse(r.out), at: Date.now() }; }
  catch { throw new BoardError('the board door answered, but not with JSON'); }
}

export interface TellOrder { verb: Verb; text: string; machine: string; dryRun: boolean }

/** The order, checked: only a known verb, a machine-shaped name and a bounded line are ever passed on. */
export function checkTell(body: any): TellOrder {
  const verb = String(body?.verb ?? '') as Verb;
  if (!VERBS.includes(verb)) throw new BoardError(`Choose what to say: ${VERBS.join(', ')}.`);
  const text = String(body?.text ?? '').trim();
  if (verb === 'say' && !text) throw new BoardError('Write the line to send.');
  if (text.length > 2000) throw new BoardError('The line is longer than 2000 characters.');
  if (text.startsWith('-')) throw new BoardError('A line cannot begin with a dash.');
  const machine = String(body?.machine ?? '').trim();
  if (machine && !SAFE_HOST.test(machine)) throw new BoardError('That is not a machine name.');
  return { verb, text, machine, dryRun: !!body?.dryRun };
}

/** Tell every agent (or every agent on one machine). `from` is the stamp each agent reads. */
export async function tell(o: TellOrder, from: string): Promise<unknown> {
  const script = door('bin', 'fleet', 'tell-all.sh');
  if (!script) throw new BoardError('The tell-all door (bin/fleet/tell-all.sh) is not in this machine’s Ymir runtime yet.');
  const args = [script, '--json', '--from', from, ...(o.machine ? ['--machine', o.machine] : []), ...(o.dryRun ? ['--dry-run'] : []), o.verb];
  if (o.text) args.push(o.text);
  const r = await run('bash', args, o.dryRun ? 60_000 : 240_000);
  if (r.code === 2) throw new BoardError(lastLine(r.err) || 'the tell-all door refused the order');
  if (r.timedOut) throw new BoardError('the tell-all door did not answer within 4 minutes; read the board before sending again');
  try { return JSON.parse(r.out); }
  catch { throw new BoardError(lastLine(r.err) || `the tell-all door exited ${r.code} without a report`); }
}
