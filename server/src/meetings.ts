/**
 * Meetings (Ymir plan 427): the meetings, one transcript, and the bot that goes in. The one door is Ymir's
 * `systems/snotra/services/vexa/meetings.sh`; it knows where the meeting engine runs. The hall adds no second road
 * and keeps no copy.
 */
import { door, lastLine, run } from './lib/ymir.js';

/** Something the user can put right; the message is shown to them. */
export class MeetingError extends Error {
  constructor(message: string, readonly status: 400 | 502 | 503 = 502) { super(message); }
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;

async function ask(args: string[], timeoutMs: number): Promise<unknown> {
  const script = door('systems', 'snotra', 'services', 'vexa', 'meetings.sh');
  if (!script) throw new MeetingError('The meetings door is not in this machine’s Ymir runtime yet.', 503);
  const r = await run('bash', [script, ...args], timeoutMs);
  if (r.timedOut) throw new MeetingError('The meetings door did not answer in time; read the list before trying again.');
  if (r.code !== 0) throw new MeetingError(lastLine(r.err).replace(/^meetings: /, '') || `the meetings door exited ${r.code}`);
  try { return JSON.parse(r.out); }
  catch { throw new MeetingError('The meetings door answered, but not with JSON.'); }
}

function checkedId(id: unknown): string {
  const s = String(id ?? '');
  if (!ID.test(s)) throw new MeetingError('That is not a meeting record.', 400);
  return s;
}

export const list = () => ask(['list', '--sync'], 120_000);
export const show = (id: unknown) => ask(['show', checkedId(id)], 60_000);
export const stop = (id: unknown) => ask(['stop', checkedId(id)], 180_000);

export function send(body: any): Promise<unknown> {
  const url = String(body?.url ?? '').trim();
  if (!/^https:\/\/[^\s"'<>]{4,2000}$/.test(url)) throw new MeetingError('Paste the meeting’s https link.', 400);
  const title = String(body?.title ?? '').trim().slice(0, 120);
  if (title.startsWith('-')) throw new MeetingError('A name cannot begin with a dash.', 400);
  const classification = body?.confidential ? 'confidential' : 'internal';
  return ask(['send', url, '--classification', classification, ...(title ? ['--title', title] : [])], 180_000);
}
