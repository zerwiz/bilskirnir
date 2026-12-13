/**
 * The doors page (plan 396 rank 5): each door of the house the hall leans on, whether it answers, what goes missing
 * without it, and the command that raises it. Every state is asked when the page asks, and nothing here raises or
 * changes a door. A door can also be checked on its own button, and the bell's check sends a real test notice.
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { env } from './env.js';
import { upcoming } from './managandr.js';
import { door, lastLine, run, ymirRuntime } from './lib/ymir.js';

/** `unknown` is a door that is set up and that this page cannot ask without using it. */
export type DoorState = 'up' | 'down' | 'not-set-up' | 'unknown';
export interface Door { id: string; name: string; state: DoorState; gives: string; detail: string; raise: string }

const answers = async (url: string) => {
  try { return (await fetch(url, { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; }
};

/** Does anything listen there? For doors with no health address. */
function listens(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    let u: URL;
    try { u = new URL(url); } catch { return resolve(false); }
    const s = net.connect({ host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port || (u.protocol === 'https:' || u.protocol === 'wss:' ? 443 : 80)) });
    const done = (v: boolean) => { s.destroy(); resolve(v); };
    s.setTimeout(3000, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

/** A door of Ymir's that is not answering: down when its script is here to raise it, else not set up. */
const missing = (...script: string[]): DoorState => (door(...script) ? 'down' : 'not-set-up');
const runtime = () => ymirRuntime().replace(os.homedir(), '~');

async function hands(): Promise<Door> {
  const url = (process.env.BILSKIRNIR_HANDS_URL || 'http://127.0.0.1:8891').replace(/\/+$/, '');
  const up = await answers(`${url}/tools`);
  const state = up ? 'up' : missing('bin', 'voice', 'voice-toolbox.py');
  return {
    id: 'hands', name: 'The house’s hands (Rödd’s toolbox)', state, raise: 'ymir-app rodd',
    gives: 'Mail reading, calendar changes, the to-do, the board and the other house tools of every agent',
    detail: up ? 'Answering.' : state === 'down' ? 'The hands are down: Rödd is not running, so agents have no house tools.' : 'Ymir’s toolbox is not on this machine.',
  };
}

async function voice(): Promise<Door> {
  const url = process.env.BILSKIRNIR_REALTIME_URL || `ws://127.0.0.1:${process.env.YMIR_VOICE_PORT || 8890}`;
  const up = await listens(url);
  return {
    id: 'voice', name: 'The voice engine', state: up ? 'up' : missing('bin', 'voice', 'voice-door.sh'), gives: 'Voice calls',
    detail: up ? 'Listening.' : 'No voice call can start.', raise: `bash ${runtime()}/bin/voice/voice-door.sh start`,
  };
}

async function speech(): Promise<Door> {
  const url = process.env.BILSKIRNIR_KOKORO_URL || 'http://127.0.0.1:8765';
  const up = await listens(url);
  return {
    id: 'speech', name: 'The speaking voice (Kokoro)', state: up ? 'up' : 'down', gives: 'Answers read aloud',
    detail: up ? 'Listening.' : 'Not listening. It may be resting until it is next needed.', raise: `systemctl --user start ${process.env.BILSKIRNIR_KOKORO_UNIT || 'kokoro-serve.service'}`,
  };
}

async function records(): Promise<Door> {
  const url = process.env.BILSKIRNIR_MCP_GATEWAY || 'http://127.0.0.1:8316';
  const up = await listens(url);
  return {
    id: 'records', name: 'The record gateway', state: up ? 'up' : missing('bin', 'bridge', 'mcp-gateway.sh'), gives: 'The well (memory), the plan ledger and the skill shelf',
    detail: up ? 'Listening.' : 'Agents cannot reach the well, the plans or the skills.', raise: `bash ${runtime()}/bin/bridge/mcp-gateway.sh start`,
  };
}

async function engine(): Promise<Door> {
  const up = await answers(`${env.hermesUrl}/health`);
  return {
    id: 'engine', name: 'The first agent’s engine (Hermes)', state: up ? 'up' : 'down', gives: 'The first agent’s answers',
    detail: up ? 'Answering.' : 'The first agent cannot answer.', raise: 'ymir-app bilskirnir',
  };
}

async function calendar(): Promise<Door> {
  const r = await upcoming('1d', 1);
  const state: DoorState = r.state === 'ok' ? 'up' : r.state === 'absent' ? 'not-set-up' : 'down';
  return {
    id: 'calendar', name: 'The calendar (Mánagandr)', state, gives: 'Reading what is coming',
    detail: r.state === 'ok' ? `Readable${r.stale ? ', from an older copy' : ''}.` : r.reason || 'The calendar could not be read.',
    raise: `bash ${runtime()}/systems/snotra/services/calendar/calendar-ask.sh status`,
  };
}

function bell(): Door {
  const off = process.env.BILSKIRNIR_BELL === '0';
  const here = !!door('bin', 'notify', 'send.sh');
  return {
    id: 'bell', name: 'The approval bell', state: off || !here ? 'not-set-up' : 'unknown', gives: 'A notice when an agent waits for you',
    detail: off ? 'Turned off with BILSKIRNIR_BELL=0.' : here ? 'The notify door is here. Send a test notice to prove it reaches you.' : 'Ymir’s notify door is not on this machine.',
    raise: off ? 'remove BILSKIRNIR_BELL=0 and start the hall again' : `bash ${runtime()}/bin/notify/send.sh --help`,
  };
}

function gimle(): Door {
  const dir = process.env.GIMLE_ENROL_DIR || path.join(os.homedir(), '.config', 'gimle');
  const held = fs.existsSync(path.join(dir, 'tokens', 'hermes.token'));
  return {
    id: 'gimle', name: 'Gimlé (the work board)', state: held ? 'unknown' : 'not-set-up', gives: 'Cards, tasks and meetings',
    detail: held ? 'This seat holds a token for it. Check it to ask the board.' : 'This seat holds no token for it.',
    raise: `python3 ${dir.replace(os.homedir(), '~')}/enrol.py check`,
  };
}

function composio(): Door {
  const set = env.composioKey !== 'unset';
  return {
    id: 'composio', name: 'Composio (outside apps)', state: set ? 'unknown' : 'not-set-up', gives: 'The apps under Connected apps',
    detail: set ? 'A key is set. Check it to ask Composio.' : 'It needs your Composio key (COMPOSIO_API_KEY). Everything else works without it.', raise: 'set COMPOSIO_API_KEY in the hall’s .env and start it again',
  };
}

export async function doorsReport(): Promise<{ doors: Door[]; at: number }> {
  const doors = await Promise.all([engine(), hands(), records(), calendar(), voice(), speech(), bell(), gimle(), composio()]);
  return { doors, at: Date.now() };
}

// ── one door, checked on demand (brief item 5) ─────────────────────────────────────────────────────

/** What a door's check found: whether it answered, in one sentence, and when. */
export interface DoorCheck { id: string; ok: boolean; answer: string; door: Door; at: number }

/** The Gimlé door's address: GIMLE_DOOR, else the one the first agent's engine is seated with. */
export function gimleDoor(hermesConfig: string): string | null {
  if (process.env.GIMLE_DOOR) return process.env.GIMLE_DOOR;
  let text = '';
  try { text = fs.readFileSync(hermesConfig, 'utf8'); } catch { return null; }
  const block = text.split(/\n(?=\s{0,4}\w[\w-]*:\s*$)/m).find((b) => /^\s*gimle:\s*$/m.test(b)) ?? text;
  const m = block.match(/["']--door["']\s*,\s*["']([^"']+)["']/) ?? block.match(/--door[ =]["']?([^\s"',\]]+)/);
  return m ? m[1] : null;
}

async function checkGimle(): Promise<Pick<DoorCheck, 'ok' | 'answer'>> {
  const dir = process.env.GIMLE_ENROL_DIR || path.join(os.homedir(), '.config', 'gimle');
  const script = path.join(dir, 'enrol.py');
  if (!fs.existsSync(script)) return { ok: false, answer: `There is no enrol.py in ${dir.replace(os.homedir(), '~')}, so this seat cannot be checked.` };
  const where = gimleDoor(path.join(env.hermesHome, 'config.yaml'));
  if (!where) return { ok: false, answer: 'The board’s address is not known here: set GIMLE_DOOR, or seat the first agent with the board.' };
  const r = await run('python3', [script, 'check', '--door', where, '--json'], 30_000, { GIMLE_ENROL_DIR: dir });
  let rows: { harness: string; state: string; why: string; expires?: string }[] = [];
  try { rows = JSON.parse(r.out).rows ?? []; } catch { /* said below */ }
  if (!rows.length) return { ok: false, answer: `The check did not answer: ${lastLine(r.err) || lastLine(r.out) || `exit ${r.code}`}.` };
  const whole = rows.filter((x) => x.state === 'ok');
  const broken = rows.filter((x) => x.state !== 'ok');
  const reach = await listens(where);
  const words = [
    whole.length ? `Whole tokens: ${whole.map((x) => x.harness).join(', ')}${whole[0]?.expires ? ` (until ${whole[0].expires})` : ''}.` : 'No harness holds a whole token.',
    broken.length ? `Not whole: ${broken.map((x) => `${x.harness} (${x.why})`).join(', ')}.` : '',
    reach ? 'The board answers.' : 'The board does not answer at its address.',
  ].filter(Boolean);
  const hermes = rows.find((x) => x.harness === 'hermes');
  return { ok: reach && (hermes ? hermes.state === 'ok' : whole.length > 0), answer: words.join(' ') };
}

async function checkBell(): Promise<Pick<DoorCheck, 'ok' | 'answer'>> {
  if (process.env.BILSKIRNIR_BELL === '0') return { ok: false, answer: 'The bell is turned off with BILSKIRNIR_BELL=0, so no notice was sent.' };
  const script = door('bin', 'notify', 'send.sh');
  if (!script) return { ok: false, answer: 'Ymir’s notify door is not on this machine, so no notice could be sent.' };
  const r = await run('bash', [script, '--source', 'engine', '--severity', 'HIGH', '--key', `bilskirnir:bell-test:${Date.now()}`,
    '--message', 'Bilskirnir: the approval bell works. This is the test notice you asked for on the Doors page.'], 60_000);
  return r.code === 0
    ? { ok: true, answer: 'Sent a test notice through the notify door. It should reach you now, as an approval would.' }
    : { ok: false, answer: `The notify door refused the test: ${lastLine(r.err) || lastLine(r.out) || `exit ${r.code}`}.` };
}

async function checkComposio(): Promise<Pick<DoorCheck, 'ok' | 'answer'>> {
  if (env.composioKey === 'unset') return { ok: false, answer: 'This needs your Composio key: set COMPOSIO_API_KEY in the hall’s .env on this machine, then start the hall again. Nothing else needs it.' };
  try {
    const r = await fetch('https://backend.composio.dev/api/v3.1/toolkits?limit=1', { headers: { 'x-api-key': env.composioKey }, signal: AbortSignal.timeout(8000) });
    if (r.ok) return { ok: true, answer: 'Composio answered and took the key.' };
    return { ok: false, answer: r.status === 401 || r.status === 403 ? 'Composio refused the key: it is wrong or revoked.' : `Composio answered ${r.status}.` };
  } catch (e: any) {
    return { ok: false, answer: e?.name === 'TimeoutError' ? 'Composio did not answer within 8 seconds.' : 'Composio could not be reached from this machine.' };
  }
}

const READS: Record<string, () => Promise<Door> | Door> = { engine, hands, records, calendar, voice, speech, bell, gimle, composio };

/** Run one door's own check and say what it found. The bell's check sends a real test notice. */
export async function checkDoor(id: string): Promise<DoorCheck | null> {
  const read = READS[id];
  if (!read) return null;
  const special = id === 'bell' ? checkBell : id === 'gimle' ? checkGimle : id === 'composio' ? checkComposio : null;
  const [d, extra] = await Promise.all([read(), special ? special() : Promise.resolve(null)]);
  const found = extra ?? { ok: d.state === 'up', answer: d.state === 'up' ? `It answers. ${d.detail}` : d.detail };
  const state: DoorState = extra ? (extra.ok ? 'up' : d.state === 'not-set-up' ? 'not-set-up' : 'down') : d.state;
  return { id, ...found, door: { ...d, state }, at: Date.now() };
}
