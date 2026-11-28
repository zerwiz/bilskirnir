/**
 * The doors page (plan 396 rank 5): each door of the house the hall leans on, whether it answers, what goes missing
 * without it, and the command that raises it. Read-only: every state is asked when the page asks, and nothing here
 * raises or changes a door.
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { env } from './env.js';
import { upcoming } from './managandr.js';
import { door, ymirRuntime } from './lib/ymir.js';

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
    detail: off ? 'Turned off with BILSKIRNIR_BELL=0.' : here ? 'The notify door is here. This page sends no test notice.' : 'Ymir’s notify door is not on this machine.',
    raise: off ? 'remove BILSKIRNIR_BELL=0 and start the hall again' : `bash ${runtime()}/bin/notify/send.sh --help`,
  };
}

function gimle(): Door {
  const dir = process.env.GIMLE_ENROL_DIR || path.join(os.homedir(), '.config', 'gimle');
  const held = fs.existsSync(path.join(dir, 'tokens', 'hermes.token'));
  return {
    id: 'gimle', name: 'Gimlé (the work board)', state: held ? 'unknown' : 'not-set-up', gives: 'Cards, tasks and meetings',
    detail: held ? 'This seat holds a token for it. This page does not call the board.' : 'This seat holds no token for it.',
    raise: `python3 ${dir.replace(os.homedir(), '~')}/enrol.py check`,
  };
}

function composio(): Door {
  const set = env.composioKey !== 'unset';
  return {
    id: 'composio', name: 'Composio (outside apps)', state: set ? 'unknown' : 'not-set-up', gives: 'The apps under Connected apps',
    detail: set ? 'A key is set. This page does not call it.' : 'No Composio key is set. Everything else works without it.', raise: 'set COMPOSIO_API_KEY in the hall’s .env and start it again',
  };
}

export async function doorsReport(): Promise<{ doors: Door[]; at: number }> {
  const doors = await Promise.all([engine(), hands(), records(), calendar(), voice(), speech(), bell(), gimle(), composio()]);
  return { doors, at: Date.now() };
}
