import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { displayFor } from './box.js';
import { cdpUrlFor, screenFor } from './computer.js';
import { db } from './db.js';
import { env } from './env.js';
import { storedTools } from './lib/walls.js';
import { piStatus, removePi, stopPi } from './pi-engine.js';
import { portListening, portOwner, reapGatewaysUnder, type PortOwner } from './engine-port.js';
import { readCapabilities, readHermesSettings } from './hermes-settings.js';
import type { EngineInfo, EngineProvider, HermesCapabilities } from './types.js';

/**
 * Every bot is run by a Hermes agent.
 *
 * - The 'primary' engine is the gateway of the Hermes home HERMES_HOME_PRIMARY, at the port that home's .env
 *   names (env.hermesUrl). One engine: its panel reads that home, and its chat goes to that gateway. When the
 *   home is the app's own (data/engines/…, as setup.sh seats it) a chosen model is written there and that
 *   gateway is reloaded; a home outside the app (the machine's ~/.hermes) is never written, restarted or stopped.
 * - A 'managed' engine is a Hermes home of our own under ENGINES_DIR/<botId> with its own
 *   `hermes gateway run`, started here and left running when this server exits. Its home sits
 *   outside ~/.hermes, so Hermes treats it as a separate tenant beside the primary gateway.
 */

export type EngineKind = 'primary' | 'managed' | 'pi';
export interface Engine { kind: EngineKind; url: string; key: string; home: string }

const botRow = (botId: string) => db.prepare('SELECT * FROM bots WHERE id=?').get(botId) as any;

// ---------- small file helpers ----------

/** KEY=value lines of a dotenv file (quotes stripped). Missing file = {}. */
function readDotenv(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return out; }
  for (const line of text.split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

function readYaml(file: string): any {
  try { return YAML.parse(fs.readFileSync(file, 'utf8')) ?? {}; } catch { return {}; }
}

function writePrivate(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

// ---------- identity ----------

/** Token a bot's Hermes agent presents to this server's MCP endpoint. `primary` names the primary bot. */
export function mcpToken(botId: string): string {
  return crypto.createHmac('sha256', env.sessionSecret).update(`mcp:${botId}`).digest('hex');
}

export function primaryBotId(): string | null {
  return (db.prepare("SELECT id FROM bots WHERE engine='primary' LIMIT 1").get() as any)?.id ?? null;
}

export function engineKind(botId: string): EngineKind | null {
  const e = botRow(botId)?.engine;
  return e === 'primary' || e === 'managed' || e === 'pi' ? e : null;
}

const homeFor = (botId: string) => path.join(env.enginesDir, botId);

let cachedPrimaryKey: string | null = null;
function primaryKey(): string {
  if (env.hermesKey) return env.hermesKey;
  if (cachedPrimaryKey === null) cachedPrimaryKey = readDotenv(path.join(env.hermesHome, '.env')).API_SERVER_KEY ?? '';
  return cachedPrimaryKey;
}

// ---------- assignment ----------

/** The first port from the hall's base that no bot of this hall has and nothing on this machine listens on. */
function freePort(): number {
  const used = new Set((db.prepare('SELECT engine_port FROM bots WHERE engine_port IS NOT NULL').all() as any[]).map((r) => r.engine_port as number));
  let p = env.enginePortBase;
  while (used.has(p) || portListening(p) === true) p++;
  return p;
}

/** Give a new agent bot its engine: the existing agent if nobody has it yet, otherwise one of our own. */
export function assignEngine(botId: string): EngineKind {
  const b = botRow(botId);
  if (!b) throw new Error('bot not found');
  if (b.engine === 'primary' || b.engine === 'managed' || b.engine === 'pi') return b.engine;
  return assignHermes(botId);
}

/** A Hermes engine for this bot: the machine's own agent if no bot holds it yet, otherwise a gateway of its own. */
function assignHermes(botId: string): 'primary' | 'managed' {
  const b = botRow(botId);
  if (b.engine_port) {
    db.prepare("UPDATE bots SET engine='managed' WHERE id=?").run(botId);
    return 'managed';
  }
  if (!primaryBotId()) {
    db.prepare("UPDATE bots SET engine='primary', engine_port=NULL WHERE id=?").run(botId);
    return 'primary';
  }
  db.prepare("UPDATE bots SET engine='managed', engine_port=? WHERE id=?").run(freePort(), botId);
  return 'managed';
}

/**
 * Move a bot to another engine (plan 259 §15.7): 'pi', or back to 'hermes'. Nothing of the other engine is removed:
 * a Hermes home and its gateway stay where they are, and a pi's session files stay for when it comes back.
 */
export async function switchEngine(botId: string, to: 'pi' | 'hermes'): Promise<EngineKind> {
  const b = botRow(botId);
  if (!b) throw new Error('bot not found');
  if (b.kind === 'room') throw new Error('A group chat has no agent of its own.');
  if (to === 'pi') {
    if (b.engine !== 'pi') db.prepare("UPDATE bots SET engine='pi' WHERE id=?").run(botId);
    return 'pi';
  }
  if (b.engine === 'primary' || b.engine === 'managed') return b.engine;
  await stopPi(botId, undefined, 'moved to Hermes');
  db.prepare('UPDATE bots SET engine=NULL WHERE id=?').run(botId);
  const kind = assignHermes(botId);
  if (kind === 'managed') provisionEngine(botId);
  return kind;
}

// ---------- a managed bot's Hermes home ----------

/** Model credentials a managed agent may inherit from the primary agent. Never messaging tokens. */
const SHARED_ENV = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN',
  'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENROUTER_API_KEY', 'XAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'NOUS_API_KEY',
  'FIRECRAWL_API_KEY', 'TAVILY_API_KEY', 'EXA_API_KEY', 'PARALLEL_API_KEY',
];

/** Parts of the primary agent's config a managed agent starts from, so it reaches the same models. */
const SHARED_CONFIG = ['model', 'providers', 'custom_providers', 'auxiliary', 'fallback_model', 'fallback_providers'];

/** The one renderer of an agent's house parts, shared with setup.sh (the primary's): house/house.py. */
const HOUSE_PY = new URL('../../house/house.py', import.meta.url).pathname;
const house = (args: string[]): string => execFileSync('python3', [HOUSE_PY, ...args], { encoding: 'utf8', timeout: 20_000 });

/** What the user called the agent: its label is its role. The soul never invents one. */
const roleOf = (b: any): string => (b.label && b.label !== b.name ? String(b.label) : 'an agent of the house');

/**
 * The soul: the house soul (who it is, whose, what it reaches) in a managed block, with whatever the user
 * wrote kept around it. Re-rendering is idempotent.
 */
function soul(b: any, existing?: string): string {
  const args = ['soul', '--name', b.name, '--role', roleOf(b), '--description', b.description ?? ''];
  const f = path.join(homeFor(b.id), '.soul-in');
  if (existing !== undefined) { fs.writeFileSync(f, existing); args.push('--existing', f); }
  try { return house(args); } finally { try { fs.rmSync(f); } catch { /* none */ } }
}

const soulCache = new Map<string, { key: string; text: string }>();
/** The house soul of a bot, for an engine that takes it as text (pi). Empty when it cannot be rendered. */
export function houseSoul(botId: string): string {
  const b = botRow(botId);
  if (!b) return '';
  const key = JSON.stringify([b.name, b.label, b.description]);
  const hit = soulCache.get(botId);
  if (hit?.key === key) return hit.text;
  let text = '';
  try { text = house(['soul', '--name', b.name, '--role', roleOf(b), '--description', b.description ?? '']).trim(); }
  catch (e: any) { console.warn(`[engine] no soul for ${b.name}: ${String(e?.message ?? e).split('\n')[0]}`); }
  soulCache.set(botId, { key, text });
  return text;
}

/** Rewrite the persona file after a rename or a new description. The primary agent keeps its own. */
export function syncPersona(botId: string) {
  const b = botRow(botId);
  if (!b || b.engine !== 'managed') return;
  const home = homeFor(botId);
  if (!fs.existsSync(home)) return;
  const file = path.join(home, 'SOUL.md');
  let had: string | undefined;
  try { had = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
  fs.writeFileSync(file, soul(b, had ?? ''));
}

function extraMcpServers(): Record<string, any> {
  if (!env.extraMcpServers) return {};
  try {
    const v = JSON.parse(env.extraMcpServers);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    console.warn('[engine] EXTRA_MCP_SERVERS is not valid JSON; ignored');
    return {};
  }
}

/** Create or refresh the home. config.yaml is created once; after that only the keys we own are patched. */
export async function writeHome(botId: string): Promise<{ home: string; key: string; display: string | null }> {
  const b = botRow(botId);
  const home = homeFor(botId);
  fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(home, 'locks'), { recursive: true });
  fs.chmodSync(home, 0o700);

  // Its screen decides which display and which Chrome it drives. Only meaningful on the computer itself.
  let display: string | null = null;
  let cdp = '';
  // On the hall's own desk (BILSKIRNIR_DESK=local) the agent runs here and its screen is in the desk's
  // container: its Chrome's DevTools port shares this machine's loopback, so the browser tools reach it,
  // but the X display stays inside the container (computer-use is for HQ_LOCAL only).
  if (env.localBox || env.desk === 'local') {
    try {
      const s = await screenFor(b.user_id, botId);
      if (env.localBox) display = displayFor(s.screenId);
      cdp = cdpUrlFor(botId, s.screenId);
    } catch (e: any) {
      console.warn(`[engine] no screen for ${b.name} yet: ${e?.message ?? e}`);
    }
  }

  const cwd = env.localBox ? `/root/grokbot/files/${botId}` : path.join(home, 'workspace');
  fs.mkdirSync(cwd, { recursive: true });

  const cfgFile = path.join(home, 'config.yaml');
  const fresh = !fs.existsSync(cfgFile);
  const cfg = fresh ? {} : readYaml(cfgFile);
  if (fresh) {
    const primary = readYaml(path.join(env.hermesHome, 'config.yaml'));
    for (const k of SHARED_CONFIG) if (primary[k] !== undefined) cfg[k] = primary[k];
    cfg.agent = { reasoning_effort: 'medium' };
  }
  // The house parts — soul's doors, the house hands, toolsets, browser, session hook — come from the one
  // renderer the primary agent uses too (house/house.py), so a new bot has a to-do, a brief, the well and an arm.
  const tools = storedTools(b.tools);
  const hp = JSON.parse(house(['parts', '--json', ...(tools ? ['--tools', tools.join(',')] : []), ...(cdp ? ['--browser', cdp] : [])]));
  cfg.platform_toolsets = { ...(cfg.platform_toolsets ?? {}), api_server: [...hp.platform_toolsets.api_server, ...(display ? ['computer_use'] : [])] };
  if (hp.hooks) cfg.hooks = hp.hooks; else delete cfg.hooks;
  cfg.terminal = { ...(cfg.terminal ?? {}), cwd };
  if (cdp) cfg.browser = { ...(cfg.browser ?? {}), cdp_url: cdp };
  cfg.mcp_servers = {
    ...(cfg.mcp_servers ?? {}),
    ...extraMcpServers(),
    ...hp.mcp_servers,
    // a Gimlé entry the user already set for this agent is theirs: the house's read-only one never replaces it
    ...(cfg.mcp_servers?.gimle ? { gimle: cfg.mcp_servers.gimle } : {}),
    // where this agent's house hands ask for the user's approval (house/hands_gate.py)
    ...(hp.mcp_servers.house ? { house: { ...hp.mcp_servers.house, env: { HQ_APPROVAL_URL: `${env.mcpBaseUrl}/mcp/${botId}/approval`, HQ_APPROVAL_TOKEN: mcpToken(botId) } } } : {}),
    hq: { url: `${env.mcpBaseUrl}/mcp/${botId}`, headers: { Authorization: `Bearer ${mcpToken(botId)}` }, timeout: 1800, connect_timeout: 30 },
  };
  writePrivate(cfgFile, YAML.stringify(cfg));

  // brought up to date at every start: the house block is refreshed, the user's own lines stay
  const soulFile = path.join(home, 'SOUL.md');
  let had: string | undefined;
  try { had = fs.readFileSync(soulFile, 'utf8'); } catch { /* a new bot */ }
  const wantSoul = soul(b, had ?? '');
  if (wantSoul !== had) fs.writeFileSync(soulFile, wantSoul);
  // the session hook runs only with the operator's consent, given once for the machine's Hermes — carried here
  try { fs.copyFileSync(path.join(os.homedir(), '.hermes', 'shell-hooks-allowlist.json'), path.join(home, 'shell-hooks-allowlist.json')); } catch { /* none given */ }

  // Subscription sign-ins live in auth.json. Start from the primary agent's; later sign-ins are this bot's own.
  const auth = path.join(home, 'auth.json');
  if (!fs.existsSync(auth)) {
    try { writePrivate(auth, fs.readFileSync(path.join(env.hermesHome, 'auth.json'), 'utf8')); } catch { /* the primary agent has none */ }
  }

  // .env is ours entirely: the API server plus inherited model keys. Keys the user added by hand are kept.
  const envFile = path.join(home, '.env');
  const mine = readDotenv(envFile);
  const key = mine.API_SERVER_KEY || crypto.randomBytes(24).toString('hex');
  const primaryEnv = readDotenv(path.join(env.hermesHome, '.env'));
  const vars: Record<string, string> = { ...mine };
  for (const k of SHARED_ENV) {
    const v = primaryEnv[k] ?? process.env[k];
    if (v && !vars[k]) vars[k] = v;
  }
  Object.assign(vars, { API_SERVER_ENABLED: 'true', API_SERVER_KEY: key, API_SERVER_PORT: String(b.engine_port), API_SERVER_HOST: '127.0.0.1' });
  if (cdp) vars.BROWSER_CDP_URL = cdp; else delete vars.BROWSER_CDP_URL;
  writePrivate(envFile, Object.entries(vars).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');

  return { home, key, display };
}

// ---------- a managed bot's gateway ----------

async function healthy(url: string, timeoutMs = 2500): Promise<any | null> {
  try {
    const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

async function keyAccepted(url: string, key: string): Promise<boolean> {
  try {
    const r = await fetch(`${url}/v1/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(4000) });
    return r.ok;
  } catch { return false; }
}

/** The gateway's pid, but only if the pid file belongs to this home and the process is alive. */
const realOrSelf = (p: string) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

function gatewayPid(home: string): number | null {
  let raw = '';
  try { raw = fs.readFileSync(path.join(home, 'gateway.pid'), 'utf8').trim(); } catch { return null; }
  let pid = NaN;
  try {
    const j = JSON.parse(raw);
    if (typeof j === 'number') pid = j;
    else {
      if (j?.hermes_home && realOrSelf(j.hermes_home) !== realOrSelf(home)) return null;
      pid = Number(j?.pid);
    }
  } catch { pid = Number(raw); }
  if (!Number.isInteger(pid) || pid <= 1) return null;
  try { process.kill(pid, 0); } catch { return null; }
  try {
    if (!fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('gateway')) return null;
  } catch { /* no /proc: trust the pid file */ }
  return pid;
}

/** Conversations opened while the home had another name are rebound to the home as named now (plan 275):
 *  house/hermes-rebind.py, run while the gateway is down. A failure is logged, never fatal. */
function rebindReceipts(home: string) {
  const script = new URL('../../house/hermes-rebind.py', import.meta.url).pathname;
  const r = spawnSync('python3', [script, home], { encoding: 'utf8', timeout: 20_000 });
  const said = (r.stdout || r.stderr || '').trim();
  if (said && !/\tcurrent$|no state\.db/.test(said)) console.log(`[engine] ${said}`);
}

/** True when every conversation receipt names this home as it is named now (house/hermes-rebind.py --check). */
function receiptsCurrent(home: string): boolean {
  const script = new URL('../../house/hermes-rebind.py', import.meta.url).pathname;
  return spawnSync('python3', [script, '--check', home], { timeout: 20_000 }).status !== 1;
}

/** The HERMES_HOME a running gateway was started with, as its own environment says (null when unreadable). */
function startedHome(pid: number): string | null {
  try {
    const e = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').find((x) => x.startsWith('HERMES_HOME='));
    return e ? e.slice('HERMES_HOME='.length) : null;
  } catch { return null; }
}

async function stopGateway(botId: string, known?: number) {
  const home = homeFor(botId);
  const pid = gatewayPid(home) ?? known;
  if (!pid) return;
  const signal = (sig: NodeJS.Signals) => {
    try { process.kill(-pid, sig); } catch { try { process.kill(pid, sig); } catch { /* gone */ } }
  };
  signal('SIGTERM');
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try { process.kill(pid, 0); } catch { return; }
  }
  signal('SIGKILL');
  await new Promise((r) => setTimeout(r, 300));
}

const starting = new Map<string, Promise<void>>();
/** Why the last start failed, and when: a failure is retried once it is half a minute old, never held forever. */
const failures = new Map<string, { msg: string; at: number }>();
const FAILURE_RETRY_MS = 30_000;
const keys = new Map<string, string>();
/** What the hall did on its own for a bot (moved it off a port another program held), shown in its engine panel. */
const notices = new Map<string, { text: string; at: number }>();
const NOTICE_MS = 10 * 60_000;
function noticeFor(botId: string): string | null {
  const n = notices.get(botId);
  return n && Date.now() - n.at < NOTICE_MS ? n.text : null;
}

/** Who listens on a managed bot's port: its own gateway (HERMES_HOME is its engine folder), nobody, or a stranger. */
function ownerOf(botId: string): PortOwner {
  const b = botRow(botId);
  if (!b?.engine_port) return { state: 'free' };
  return portOwner(b.engine_port, homeFor(botId), [gatewayPid(homeFor(botId))]);
}

/** Another program holds the bot's port: never talk to it, never stop it; take the next free port and say so. */
function moveOffPort(botId: string, holder: { pid: number | null }) {
  const b = botRow(botId);
  const old = b.engine_port;
  const port = freePort();
  db.prepare('UPDATE bots SET engine_port=? WHERE id=?').run(port, botId);
  optionsCache.delete(botId);
  const text = `Port ${old} is held by another program${holder.pid ? ` (pid ${holder.pid})` : ''}, so ${b.name} moved to port ${port}.`;
  notices.set(botId, { text, at: Date.now() });
  console.warn(`[engine] ${b.name}: ${text}`);
}

function managedUrl(botId: string): string {
  return `http://127.0.0.1:${botRow(botId).engine_port}`;
}

function managedKey(botId: string): string {
  let k = keys.get(botId);
  if (!k) {
    k = readDotenv(path.join(homeFor(botId), '.env')).API_SERVER_KEY ?? '';
    if (k) keys.set(botId, k);
  }
  return k;
}

async function startGateway(botId: string): Promise<void> {
  const b = botRow(botId);
  if (!b || b.engine !== 'managed') throw new Error('not a managed engine');
  if (!b.engine_port) db.prepare('UPDATE bots SET engine_port=? WHERE id=?').run(freePort(), botId);

  // plan 421 part 3: the program on the port must be this bot's own gateway. A stranger (another hall's gateway, a test
  // hall's, anything) is never adopted, never sent a message and never stopped: the bot moves to a free port.
  let owner = ownerOf(botId);
  if (owner.state === 'stranger') { moveOffPort(botId, owner); owner = { state: 'free' }; }
  let url = managedUrl(botId);

  // A gateway from an earlier run of this server is still good: use it as it is — but only when it was started with
  // this agent's home as it is named NOW (plan 275, 2026-11-13). One started through the pin (releases/<sha>/…)
  // resolves its profile to the real path while its own HERMES_HOME says the other, and refuses every message with
  // profile_mismatch; it is stopped and started again with the physical home.
  const running = gatewayPid(homeFor(botId));
  const startedWith = running ? startedHome(running) : null;
  const sameHome = (!startedWith || startedWith === homeFor(botId)) && receiptsCurrent(homeFor(botId));
  if (!sameHome) console.warn(`[engine] ${botId}: its gateway was started with ${startedWith}; restarting it with ${homeFor(botId)}`);
  if (sameHome && owner.state !== 'free' && (await healthy(url)) && managedKey(botId) && (await keyAccepted(url, managedKey(botId)))) return;
  if (owner.state !== 'free' && (await healthy(url))) {
    if (owner.state === 'mine' || gatewayPid(homeFor(botId))) await stopGateway(botId, owner.state === 'mine' ? owner.pid : undefined);
    else { moveOffPort(botId, { pid: null }); url = managedUrl(botId); }   // no /proc here, and our key was refused: a stranger
  }

  const { home, key, display } = await writeHome(botId);
  keys.set(botId, key);
  if (gatewayPid(home)) await stopGateway(botId);

  const log = fs.openSync(path.join(home, 'logs', 'gateway.out.log'), 'a');
  rebindReceipts(home);
  const child = spawn(env.hermesBin, ['gateway', 'run', '--no-supervise'], {
    cwd: home,
    detached: true,
    stdio: ['ignore', log, log],
    // Only what the agent needs. None of this server's secrets, and nothing of the primary agent's messaging.
    env: {
      PATH: process.env.PATH ?? '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      HOME: process.env.HOME ?? '/root',
      USER: process.env.USER ?? 'root',
      LANG: process.env.LANG ?? 'C.UTF-8',
      HERMES_HOME: home,
      HERMES_GATEWAY_LOCK_DIR: path.join(home, 'locks'),
      // Hermes' browser tool talks to a helper process it finds under this folder. With the default
      // (one folder per HOME) every agent on the computer would end up driving the same browser.
      BH_HOME: path.join(home, 'browser-harness'),
      ...(display ? { DISPLAY: display } : {}),
    },
  });
  fs.closeSync(log);
  let exited: string | null = null;
  child.once('error', (e) => { exited = `could not run ${env.hermesBin}: ${e.message}`; });
  child.once('exit', (code) => { exited = `the agent stopped while starting (exit ${code}). See ${path.join(home, 'logs', 'gateway.out.log')}`; });
  child.unref();

  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (exited) throw new Error(exited);
    if (await healthy(url, 1500)) {
      if (ownerOf(botId).state === 'stranger') throw new Error(`Port ${botRow(botId).engine_port} was taken by another program while ${b.name} started.`);
      console.log(`[engine] ${b.name}: gateway up on ${url}`);
      return;
    }
  }
  throw new Error('The agent did not come up within 90 seconds.');
}

/** Start (or adopt) the bot's gateway. Safe to call often; concurrent calls share one start. */
function ensureManaged(botId: string): Promise<void> {
  let p = starting.get(botId);
  if (!p) {
    p = startGateway(botId)
      .then(() => { failures.delete(botId); })
      .catch((e: any) => {
        const msg = String(e?.message ?? e);
        failures.set(botId, { msg, at: Date.now() });
        console.warn(`[engine] ${botId}: ${msg}`);
        throw e;
      })
      .finally(() => starting.delete(botId));
    starting.set(botId, p);
  }
  return p;
}

/** Where to send this bot's turns. Starts its gateway if it is not running. */
export async function engineFor(botId: string): Promise<Engine & { kind: 'primary' | 'managed' }> {
  let kind = engineKind(botId);
  if (!kind) {
    const b = botRow(botId);
    if (!b) throw new Error('bot not found');
    if (b.kind === 'room') throw new Error('A group chat has no agent of its own.');
    kind = assignEngine(botId);
  }
  if (kind === 'pi') throw new Error('This agent runs on pi, not on a Hermes gateway.');
  if (kind === 'primary') return { kind, url: env.hermesUrl, key: primaryKey(), home: env.hermesHome };
  // plan 421 part 3: only the bot's own gateway is spoken to. A stranger on the port is never sent a message.
  if (!(await ownGatewayAnswers(botId))) await ensureManaged(botId);
  return { kind, url: managedUrl(botId), key: managedKey(botId), home: homeFor(botId) };
}

const keyChecked = new Map<string, number>();
/** The managed bot's own gateway is up on its port: by /proc where it can be read, else by the gateway taking our key. */
async function ownGatewayAnswers(botId: string): Promise<boolean> {
  const url = managedUrl(botId);
  const key = managedKey(botId);
  if (!key) return false;
  const owner = ownerOf(botId);
  if (owner.state === 'free' || owner.state === 'stranger') return false;
  if (!(await healthy(url, 1500))) return false;
  if (owner.state === 'mine') return true;
  const at = keyChecked.get(botId);
  if (at && Date.now() - at < 30_000) return true;
  if (!(await keyAccepted(url, key))) return false;
  keyChecked.set(botId, Date.now());
  return true;
}

/** The bot's Hermes home, without starting anything (memory files, sign-in commands). */
export function engineHome(botId: string): string | null {
  const kind = engineKind(botId);
  return kind === 'primary' ? env.hermesHome : kind === 'managed' ? homeFor(botId) : null;
}

/**
 * Hermes can run a private screen of its own for a profile (its "Bot Desktop": an Xvnc display with
 * state in <home>/bot-desktop). While that screen is up, the agent's computer-use tool acts there and
 * not on the screen this app shows (so does its browser tool, unless the config pins it to a Chrome
 * with `browser.cdp_url`), so the user could be watching an idle desktop.
 */
export function ownScreenOn(botId: string): boolean {
  const home = engineHome(botId);
  if (!home) return false;
  const dir = path.join(home, 'bot-desktop');
  try {
    // launcher.pid holds "<pid> <create time>"; the env file appears once the screen is usable.
    const pid = Number(fs.readFileSync(path.join(dir, 'launcher.pid'), 'utf8').trim().split(/\s+/)[0]);
    if (!Number.isInteger(pid) || pid <= 1 || !fs.existsSync(path.join(dir, 'env'))) return false;
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === 'EPERM';
  }
}

/** Ask Hermes to stop that private screen. Hermes refuses while a person is using it; the refusal is passed on. */
export function stopOwnScreen(botId: string): Promise<void> {
  const home = engineHome(botId);
  if (!home) return Promise.reject(new Error('This room has no agent behind it.'));
  return new Promise((resolve, reject) => {
    execFile(env.hermesBin, ['computer-use', 'screen', 'stop'], { env: { ...process.env, HERMES_HOME: home }, timeout: 60_000 }, (err, stdout, stderr) => {
      if (!ownScreenOn(botId)) return resolve();
      const said = `${stderr || ''}\n${stdout || ''}`.trim().split('\n').filter(Boolean).pop();
      reject(new Error(said || (err ? String(err.message) : 'The screen is still running.')));
    });
  });
}

/** Start the gateway in the background (after creating a bot, or on server start). */
export function provisionEngine(botId: string) {
  if (engineKind(botId) === 'managed') ensureManaged(botId).catch(() => {});
}

export async function restartEngine(botId: string): Promise<void> {
  if (engineKind(botId) !== 'managed') return;
  await starting.get(botId)?.catch(() => {});
  await stopGateway(botId);
  optionsCache.delete(botId);
  provisionEngine(botId);
}

/** While the primary's gateway reloads, its panel reads "starting", not "not answering". */
let primaryReloading: Promise<void> | null = null;

/**
 * Reload an agent's gateway so a new model takes effect. A managed engine restarts as always. The primary
 * is reloaded only when its home is the app's own (data/engines/…, as setup.sh seats it): the machine's
 * ~/.hermes serves messaging too and is never touched from here. It returns once the gateway answers again.
 */
export async function reloadEngine(botId: string): Promise<'restarted' | 'not-ours'> {
  const kind = engineKind(botId);
  if (kind === 'managed') { await restartEngine(botId); return 'restarted'; }
  if (kind !== 'primary') return 'not-ours';
  const home = env.hermesHome;
  if (!path.resolve(home).startsWith(path.resolve(env.enginesDir) + path.sep)) return 'not-ours';
  const run = reloadPrimary(botId, home);
  primaryReloading = run.then(() => {}, () => {});
  try { await run; } finally { primaryReloading = null; }
  return 'restarted';
}

/** Stop the primary's gateway, start it again from its home, and wait (up to a minute) until it answers. */
async function reloadPrimary(botId: string, home: string): Promise<void> {
  const pid = gatewayPid(home);
  if (pid) {
    const signal = (sig: NodeJS.Signals) => { try { process.kill(-pid, sig); } catch { try { process.kill(pid, sig); } catch { /* gone */ } } };
    signal('SIGTERM');
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try { process.kill(pid, 0); } catch { break; }
    }
    try { process.kill(pid, 0); signal('SIGKILL'); } catch { /* down */ }
  }
  optionsCache.delete(botId);
  fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
  const log = fs.openSync(path.join(home, 'logs', 'gateway.out.log'), 'a');
  rebindReceipts(home);
  const child = spawn(env.hermesBin, ['gateway', 'run', '--no-supervise'], {
    cwd: home, detached: true, stdio: ['ignore', log, log],
    env: { ...process.env, HERMES_HOME: home },
  });
  fs.closeSync(log);
  let exited = false;
  child.once('error', (e) => { exited = true; console.warn(`[engine] could not run ${env.hermesBin}: ${e.message}`); });
  child.once('exit', () => { exited = true; });
  child.unref();
  for (let i = 0; i < 60 && !exited; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await healthy(env.hermesUrl, 1500)) return;
  }
}

/** The bot is gone: stop its gateway and delete its home. The primary agent is left alone. */
export async function removeEngine(botId: string): Promise<void> {
  await removePi(botId).catch((e) => console.warn('[pi] remove failed', e?.message ?? e));
  const home = homeFor(botId);
  if (!fs.existsSync(home)) return;
  await starting.get(botId)?.catch(() => {});
  await stopGateway(botId);
  keys.delete(botId);
  failures.delete(botId);
  optionsCache.delete(botId);
  if (path.resolve(home).startsWith(path.resolve(env.enginesDir) + path.sep)) fs.rmSync(home, { recursive: true, force: true });
}

/** On server start: give older bots an engine, then bring the managed gateways up. */
export function initEngines() {
  fs.mkdirSync(env.enginesDir, { recursive: true });
  const bots = db.prepare("SELECT id, is_primary FROM bots WHERE engine IS NULL AND COALESCE(kind,'agent') <> 'room' AND COALESCE(hidden,0)=0 ORDER BY is_primary DESC, created_at ASC").all() as any[];
  for (const b of bots) assignEngine(b.id);
  for (const b of db.prepare("SELECT id FROM bots WHERE engine='managed'").all() as any[]) provisionEngine(b.id);
}

// ---------- what the settings panel shows ----------

/** Providers worth showing even when not signed in. */
const WELL_KNOWN = ['anthropic', 'openai-codex', 'xai-oauth', 'xai', 'openrouter', 'nous', 'gemini', 'openai-api'];

const optionsCache = new Map<string, { at: number; data: any }>();

async function modelOptions(botId: string, e: { url: string; key: string }): Promise<any | null> {
  const hit = optionsCache.get(botId);
  if (hit && Date.now() - hit.at < 15_000) return hit.data;
  try {
    const r = await fetch(`${e.url}/api/model/options`, { headers: e.key ? { Authorization: `Bearer ${e.key}` } : {}, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const data = await r.json();
    optionsCache.set(botId, { at: Date.now(), data });
    return data;
  } catch { return null; }
}

function toProviders(data: any): EngineProvider[] {
  const list: any[] = Array.isArray(data?.providers) ? data.providers : [];
  const out = list
    .filter((p) => p?.slug && (p.authenticated || WELL_KNOWN.includes(p.slug)))
    .map((p): EngineProvider => {
      const featured = Array.isArray(p.featured_models) && p.featured_models.length ? p.featured_models : Array.isArray(p.models) ? p.models : [];
      return {
        id: String(p.slug),
        name: p.slug === 'anthropic' ? 'Claude (Anthropic)' : String(p.name ?? p.slug),
        // Hermes lists Anthropic as an API-key provider, yet it can also sign in to a Claude subscription. Offer that until a key is in place.
        kind: String(p.auth_type ?? '').includes('oauth') || (p.slug === 'anthropic' && !p.authenticated) ? 'subscription' : 'api_key',
        connected: !!p.authenticated,
        models: featured.filter((m: unknown) => typeof m === 'string').slice(0, 12),
      };
    });
  const rank = (p: EngineProvider) => (p.connected ? 0 : 1) * 100 + (WELL_KNOWN.indexOf(p.id) < 0 ? 50 : WELL_KNOWN.indexOf(p.id));
  return out.sort((a, b) => rank(a) - rank(b));
}

export async function engineInfo(botId: string): Promise<EngineInfo> {
  const b = botRow(botId);
  if (!b) throw new Error('bot not found');
  const kind = engineKind(botId);
  const home = engineHome(botId);
  // plan 421 part 4: what the bot's own Hermes config says it runs on, so the panel shows it even while the gateway is down
  const hermes = home ? readHermesSettings(home) : null;
  const base: EngineInfo = { botId, engine: kind === 'pi' ? 'pi' : 'hermes', profile: kind === 'primary' ? 'default' : botId, status: 'stopped', error: null, model: b.model ?? hermes?.model ?? null, provider: b.provider ?? hermes?.provider ?? null, version: null, providers: [], ownScreen: kind && kind !== 'pi' ? ownScreenOn(botId) : false, hermes, notice: noticeFor(botId) };
  if (!kind) return { ...base, status: 'error', error: 'This room has no agent behind it.' };
  if (kind === 'pi') {
    // pi has no gateway to ask: it is "ready" when its binary runs, and its conversation's process is described as is.
    const pi = piStatus(botId, b.generation);
    const v = await piVersion();
    return { ...base, profile: 'pi', status: v.ok ? 'ready' : 'error', error: v.ok ? null : v.error, version: v.ok ? v.version : null, pi };
  }

  let e: { url: string; key: string };
  if (kind === 'primary') e = { url: env.hermesUrl, key: primaryKey() };
  else {
    if (!b.engine_port) return { ...base, status: 'error', error: 'No port assigned.' };
    e = { url: managedUrl(botId), key: managedKey(botId) };
    // plan 421 part 3: a stranger on the port is named, never asked; the start moves the bot to a free port
    const owner = ownerOf(botId);
    if (owner.state === 'stranger') {
      if (!starting.has(botId)) provisionEngine(botId);
      return { ...base, status: 'starting', notice: `Port ${b.engine_port} is held by another program${owner.pid ? ` (pid ${owner.pid})` : ''}; moving ${b.name} to a free port.` };
    }
  }

  const health = await healthy(e.url);
  if (!health) {
    if (kind === 'primary') return primaryReloading ? { ...base, status: 'starting' } : { ...base, status: 'error', error: `The agent at ${env.hermesUrl} is not answering.` };
    if (starting.has(botId)) return { ...base, status: 'starting' };
    const failed = failures.get(botId);
    if (failed && Date.now() - failed.at < FAILURE_RETRY_MS) return { ...base, status: 'error', error: failed.msg };
    provisionEngine(botId);
    return { ...base, status: 'starting' };
  }
  if (kind === 'managed' && starting.has(botId)) return { ...base, status: 'starting' };

  const data = await modelOptions(botId, e);
  return {
    ...base,
    status: 'ready',
    version: typeof health.version === 'string' && health.version !== 'unknown' ? health.version : null,
    model: b.model ?? data?.model ?? hermes?.model ?? null,
    provider: b.provider ?? data?.provider ?? hermes?.provider ?? null,
    providers: toProviders(data),
  };
}

let piVersionCache: { at: number; v: { ok: true; version: string } | { ok: false; error: string } } | null = null;
/** `pi --version`, remembered for a minute: whether the pi engine can start at all on this machine. */
function piVersion(): Promise<{ ok: true; version: string } | { ok: false; error: string }> {
  if (piVersionCache && Date.now() - piVersionCache.at < 60_000) return Promise.resolve(piVersionCache.v);
  return new Promise((resolve) => {
    execFile(env.piBin, ['--version'], { timeout: 15_000 }, (err, out) => {
      const v = err
        ? { ok: false as const, error: `pi does not run here (${env.piBin}): ${(err as any).code === 'ENOENT' ? 'not found' : String(err.message).slice(0, 160)}` }
        : { ok: true as const, version: String(out).trim().split('\n').pop() ?? '' };
      piVersionCache = { at: Date.now(), v };
      resolve(v);
    });
  });
}

/** After a sign-in the provider list changes; drop what we remembered. */
export function forgetEngineOptions(botId: string) { optionsCache.delete(botId); }

/**
 * What the bot's Hermes can use (plan 421 part 4b): its MCP servers, toolsets and skills, read from its own Hermes home
 * (the primary's is HERMES_HOME_PRIMARY, ~/.hermes by default), and from its gateway when that is up and its own.
 */
export async function engineCapabilities(botId: string): Promise<HermesCapabilities> {
  const kind = engineKind(botId);
  const empty: HermesCapabilities = { engine: kind === 'pi' ? 'pi' : kind ? 'hermes' : 'none', found: false, running: false, source: 'config', mcp: [], toolsets: [], skills: [] };
  const home = engineHome(botId);
  if (!home || (kind !== 'primary' && kind !== 'managed')) return empty;
  let live: { url: string; key: string } | null = null;
  let notice: string | null = null;
  if (kind === 'managed') {
    if (await ownGatewayAnswers(botId)) live = { url: managedUrl(botId), key: managedKey(botId) };
  } else if (await healthy(env.hermesUrl, 1500)) {
    // the primary is reached at HERMES_URL; its answer counts only when the program there runs from this same home
    const port = Number(new URL(env.hermesUrl).port || 80);
    const loop = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(new URL(env.hermesUrl).hostname);
    const o = loop ? portOwner(port, home, [gatewayPid(home)]) : { state: 'unknown' as const };
    if (o.state === 'stranger') notice = `The agent answering at port ${port} runs from another Hermes home than these settings; what it can use may differ.`;
    else live = { url: env.hermesUrl, key: primaryKey() };
  }
  return { ...empty, ...(await readCapabilities(home, live)), engine: 'hermes', notice };
}

/** A test hall stops the gateways it started when it stops; the live hall leaves its own running, as always. */
export async function stopTestHallGateways(): Promise<void> {
  if (!env.testHall) return;
  const gone = await reapGatewaysUnder(env.enginesDir);
  if (gone.length) console.log(`[engine] test hall: stopped ${gone.length} process(es) under its engines folder`);
}
