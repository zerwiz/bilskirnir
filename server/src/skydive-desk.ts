// Vár drives the shared computer through Rödd's computer-use core (skydive-core/, seated byte for byte, never copied
// by hand: scripts/skydive-core-sync.sh). This file is the platform half — what the core asks of a screen:
// context, one picture, the hands, a place to draw and a log — here for one Xvnc screen on the house's desk.
// The walls, the model road, the stop and the "do it" confirmation are the core's, so they are the same as Rödd's.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskConfig, deskIsLocal } from './desk-local.js';
import { cdpPortFor } from './desk.js';
import { readyScreen } from './computer.js';
import { machine, machineId } from './machine.js';
import { hub } from './lib/hub.js';
import { controlHeld } from './control.js';

const core = (file: string) => import(new URL(`../../skydive-core/${file}`, import.meta.url).href);
const coreMods: any = { session: await core('session.mjs'), tools: await core('tools.mjs'), act: await core('act.mjs') };

/** The tools the voice mind is given for the computer (same names and words as Rödd's). */
export const SKYDIVE_TOOL_DEFS: any[] = coreMods.tools.TOOL_DEFS;
export const SKYDIVE_TOOL_NAMES: string[] = coreMods.tools.TOOL_NAMES;

export const q = (s: string) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// ---------------------------------------------------------------- the model roads (never in this repository)

interface Road { name: string; baseUrl: string; model: string; key: string; [k: string]: unknown }

function readKey(from: unknown, env: NodeJS.ProcessEnv): string {
  const [kind, ...rest] = String(from ?? '').split(':');
  const name = rest.join(':');
  try {
    if (kind === 'env') return env[name] ?? '';
    if (kind === 'file') return fs.readFileSync(name.replace(/^~(?=\/)/, env.HOME ?? '~'), 'utf8').trim();
    if (kind === 'pi') return JSON.parse(fs.readFileSync(path.join(env.HOME ?? '', '.pi/agent/auth.json'), 'utf8'))[name]?.key ?? '';
  } catch { return ''; }
  return '';
}

/** The vision roads and the operator's own deny words: BILSKIRNIR_SKYDIVE_CONFIG, else this app's file in the config
 *  folder, else Rödd's file (one house, one vision model). The format is Rödd's `skydive.json`. */
export function loadSkydiveConfig(env: NodeJS.ProcessEnv = process.env): { roads: Road[]; deny: string[]; maxSide: number } {
  const cfg = env.XDG_CONFIG_HOME || path.join(env.HOME || os.homedir(), '.config');
  const files = [env.BILSKIRNIR_SKYDIVE_CONFIG, path.join(cfg, 'bilskirnir', 'skydive.json'), path.join(cfg, 'rodd', 'skydive.json')].filter(Boolean) as string[];
  let raw: any = {};
  for (const f of files) { try { raw = JSON.parse(fs.readFileSync(f, 'utf8')); break; } catch { /* the next one */ } }
  let roads: any[] = Array.isArray(raw.roads) ? raw.roads : [];
  if (!roads.length && env.BILSKIRNIR_SKYDIVE_BASE_URL && env.BILSKIRNIR_SKYDIVE_MODEL) {
    roads = [{ name: 'env', baseUrl: env.BILSKIRNIR_SKYDIVE_BASE_URL, model: env.BILSKIRNIR_SKYDIVE_MODEL, keyFrom: 'env:BILSKIRNIR_SKYDIVE_KEY' }];
  }
  return {
    roads: roads.filter((r) => r && r.baseUrl && r.model).map((r) => ({ ...r, name: r.name || r.model, key: readKey(r.keyFrom, env) })),
    deny: Array.isArray(raw.deny) ? raw.deny.filter((d: unknown) => typeof d === 'string' && d) : [],
    maxSide: Number(raw.maxSide) > 400 ? Number(raw.maxSide) : 1568,
  };
}

// ---------------------------------------------------------------- the platform: one screen of the desk

export type Bash = (command: string, timeoutSec?: number) => Promise<{ success: boolean; output: string; exit_code: number }>;
export interface DeskDeps {
  bash: Bash;
  /** Tell the page: a drawing, or the state. */
  emit: (ev: Record<string, unknown>) => void;
  /** The person holds this screen (Take control): the hands stand still. */
  held: () => boolean;
  /** Open an address in the browser on this screen (its DevTools port); returns whether it did. */
  openTab: (url: string) => Promise<boolean>;
  logFile?: string;
  maxSide?: number;
}

/** A path the hands must never open in the browser: the browser's own profile, keys, the screens' VNC password. */
export const FILE_WALL = /(^|\/)(\.config\/(chromium|google-chrome)|\.ssh|\.gnupg|\.aws|\.env|vnc\.pass|passwd|shadow|id_[a-z0-9]+)(\/|$|\.)/i;

const APPS: Record<string, string> = {
  browser: 'chromium', chromium: 'chromium', chrome: 'chromium', 'google chrome': 'chromium', web: 'chromium', internet: 'chromium',
  terminal: 'xfce4-terminal', console: 'xfce4-terminal', xterm: 'xfce4-terminal',
};

export function parseWindows(listing: string): { app: string; title: string; id: string }[] {
  const out: { app: string; title: string; id: string }[] = [];
  for (const line of listing.split('\n')) {
    const m = line.match(/^(0x[0-9a-f]+)\s+(-?\d+)\s+(\S+)\s+\S+\s?(.*)$/i);
    if (!m || m[2] === '-1') continue;
    out.push({ id: m[1].toLowerCase(), app: (m[3].split('.').pop() ?? '').toLowerCase(), title: m[4].trim() });
  }
  return out;
}

export function createDeskPlatform(d: DeskDeps) {
  let screen = { width: 1280, height: 800 };
  const maxSide = d.maxSide ?? 1568;
  const px = (v: number, n: number) => Math.round((v / 1000) * (n - 1));
  const mustFree = () => { if (d.held()) throw new Error('you have this screen, so I keep my hands off'); };

  return {
    async context() {
      const r = await d.bash('wmctrl -lx; echo ---; xdotool getactivewindow 2>/dev/null || true', 10);
      if (!r.success) throw new Error('the desk does not list its windows');
      const [list, act] = r.output.split('\n---\n');
      const windows = parseWindows(list ?? '');
      const idHex = (act ?? '').trim() && /^\d+$/.test((act ?? '').trim()) ? `0x${Number(act.trim()).toString(16).padStart(8, '0')}` : '';
      const active = windows.find((w) => w.id === idHex) ?? null;
      return {
        windows: windows.map((w) => ({ app: w.app, title: w.title })),
        active: active ? { app: active.app, title: active.title } : null,
        passwordFocused: null,   // an X desk publishes no accessibility tree: the title and the picture walls are what hold
        deskBusy: '',            // the house's call desk is the operator's own, not this container
        sealed: '',
      };
    },
    async capture(signal?: AbortSignal) {
      const r = await d.bash(`xdotool getdisplaygeometry; import -window root -resize ${maxSide}x${maxSide}\\> -quality 80 jpeg:- | base64 -w0`, 30);
      if (signal?.aborted) throw new Error('stopped');
      const nl = r.output.indexOf('\n');
      const [w, h] = r.output.slice(0, nl).trim().split(/\s+/).map(Number);
      const data = r.output.slice(nl + 1).trim();
      if (!r.success || !data || !w || !h) throw new Error('no picture from the desk');
      screen = { width: w, height: h };
      const scale = Math.min(1, maxSide / Math.max(w, h));
      return { mime: 'image/jpeg', data, width: Math.round(w * scale), height: Math.round(h * scale), screen: { ...screen } };
    },
    draw(marks: unknown[]) { d.emit({ marks }); },
    clear() { d.emit({ marks: [] }); },
    startAct() { mustFree(); },
    userMoved: () => d.held(),
    async perform(action: any, frame: any, signal?: AbortSignal) {
      mustFree();
      const s = frame?.screen ?? screen;
      const run = async (cmd: string) => {
        const r = await d.bash(cmd, 20);
        if (signal?.aborted) return;
        if (!r.success) throw new Error(r.output.trim().slice(-200) || `${action.do} failed`);
      };
      switch (action.do) {
        case 'click': {
          const btn = action.button === 'right' ? 3 : 1;
          await run(`xdotool mousemove ${px(action.x, s.width)} ${px(action.y, s.height)} click ${action.double ? '--repeat 2 --delay 90 ' : ''}${btn}`);
          return;
        }
        case 'type': await run(`xdotool type --delay 25 -- ${q(action.text)}`); return;
        case 'key': await run(`xdotool key -- ${q(action.keys)}`); return;
        case 'scroll':
          await run(`xdotool mousemove ${px(action.x, s.width)} ${px(action.y, s.height)} click --repeat ${Math.abs(action.dy)} --delay 40 ${action.dy > 0 ? 5 : 4}`);
          return;
        case 'launch': {
          const key = String(action.app).toLowerCase();
          const bin = APPS[key] ?? key.replace(/\s+/g, '-');
          if (!/^[a-z0-9][a-z0-9.+_-]*$/.test(bin)) throw new Error(`I cannot start ${action.app}`);
          await run(`command -v ${q(bin)} >/dev/null || { echo "${bin} is not installed on this computer"; exit 1; }; (nohup ${q(bin)} >/dev/null 2>&1 &)`);
          return;
        }
        case 'focus': await run(`wmctrl -a ${q(action.title)}`); return;
        case 'url':
          if (!(await d.openTab(action.url))) await run(`(nohup chromium ${q(action.url)} >/dev/null 2>&1 &)`);
          return;
        case 'open': {
          const file = String(action.path).replace(/^~(?=\/)/, '/root');
          if (FILE_WALL.test(file)) throw new Error('that file is not one I open');
          if (!(await d.openTab(`file://${file}`))) throw new Error('I could not open that file');
          return;
        }
        default: throw new Error(`I cannot do ${action.do} here`);
      }
    },
    log(entry: Record<string, unknown>) {
      if (!d.logFile) return;
      try {
        fs.mkdirSync(path.dirname(d.logFile), { recursive: true });
        fs.appendFileSync(d.logFile, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
      } catch { /* a log that fails never breaks the act */ }
    },
  };
}

// ---------------------------------------------------------------- one session per agent

interface Live { sk: any; screenId: string; userId: string }
const SEATED = '\0seated-by-a-test';
const live = new Map<string, Live>();

export interface SkydiveState { on: boolean; busy: boolean; asking: boolean; ask: string; marks: unknown[] }
const lastMarks = new Map<string, unknown[]>();

export function skydiveState(botId: string): SkydiveState {
  const sk = live.get(botId)?.sk;
  const pending = sk?.errand?.pending;
  return {
    on: !!sk?.on, busy: !!sk?.running, asking: !!pending,
    ask: pending ? coreMods.act.describe(pending.action) : '',
    marks: lastMarks.get(botId) ?? [],
  };
}

function announce(userId: string, botId: string) {
  hub.emit(userId, { type: 'skydive', botId, ...skydiveState(botId) } as any);
}

async function openTabOn(screenId: string, url: string): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${cdpPortFor(screenId)}/json/new?${encodeURI(url)}`, { method: 'PUT', signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch { return false; }
}

async function sessionFor(userId: string, botId: string): Promise<Live> {
  const seated = live.get(botId);
  if (seated?.screenId === SEATED) return seated;
  const { screenId } = await readyScreen(userId, botId);
  const have = live.get(botId);
  if (have && have.screenId === screenId) return have;
  have?.sk.running?.abort();
  const conf = loadSkydiveConfig();
  const platform = createDeskPlatform({
    bash: (command, timeout) => machine.bash(machineId(), screenId, command, timeout),
    emit: (ev) => { if ('marks' in ev) lastMarks.set(botId, ev.marks as unknown[]); announce(userId, botId); },
    held: () => controlHeld(botId),
    openTab: (url) => openTabOn(screenId, url),
    logFile: path.join(path.dirname(deskConfig.passwordFile), 'skydive.jsonl'),
    maxSide: conf.maxSide,
  });
  const sk = new coreMods.session.Skydive({ platform, roads: conf.roads, deny: conf.deny, sessionId: `bilskirnir-${botId}` });
  sk.onChange(() => announce(userId, botId));
  const made = { sk, screenId, userId };
  live.set(botId, made);
  return made;
}

/** One tool call from the voice mind. Her own computer is hers to look at, so the mode opens with the first look. */
export async function skydiveTool(userId: string, botId: string, name: string, args: Record<string, unknown> = {}): Promise<{ output: string; ask?: string }> {
  if (!SKYDIVE_TOOL_NAMES.includes(name)) return { output: `unknown tool ${name}` };
  if (!deskIsLocal() && !machineId()) return { output: 'No computer is set up for the team yet.' };
  const { sk } = await sessionFor(userId, botId);
  if (name !== 'skydive_mode' && name !== 'screen_stop' && !sk.on) await sk.setMode(true);
  if (name === 'skydive_mode' && args.on === undefined) args = { on: true };
  const result = await coreMods.tools.runTool(sk, name, args);
  announce(userId, botId);
  return result;
}

/** What the person says, as it is transcribed: stop, yes and no are theirs only. */
export async function skydiveHeard(botId: string, text: string, opts: { partial?: boolean } = {}) {
  const l = live.get(botId);
  if (l) await l.sk.heard(text, opts);
}

/** His click on "Yes, do it" or "No" in the page — the other thing that can say yes. */
export async function skydiveAnswer(botId: string, yes: boolean): Promise<{ output: string }> {
  const l = live.get(botId);
  if (!l?.sk.errand?.pending) return { output: 'Nothing is waiting for a yes.' };
  if (!yes) { await l.sk.deny_(); return { output: 'Declined.' }; }
  l.sk.approve();
  return { output: (await l.sk.confirm()).answer };
}

/** A person took the screen: stop any step under way, and leave the mode as it was. */
export async function skydiveYield(botId: string) {
  const l = live.get(botId);
  if (l && (l.sk.running || l.sk.errand)) { await l.sk.stop(); announce(l.userId, botId); }
}

export async function skydiveStop(botId: string) {
  const l = live.get(botId);
  if (l) { await l.sk.setMode(false); announce(l.userId, botId); }
}

/** Test seam: a platform of the caller's own. */
export function __seatForTest(botId: string, userId: string, platform: any, roads: any[]) {
  const sk = new coreMods.session.Skydive({ platform, roads, deny: [], sessionId: 'test', minGapMs: 0, showMs: 0, settleMs: 0 });
  sk.onChange(() => announce(userId, botId));
  live.set(botId, { sk, screenId: SEATED, userId });
  return sk;
}
