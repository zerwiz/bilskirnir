import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootRefusal } from './lib/walls.js';

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

/** A secret from NAME, or from the file named by NAME_FILE (so keys need not sit in .env). */
function secret(name: string): string {
  const direct = process.env[name];
  if (direct) return direct;
  const file = process.env[`${name}_FILE`];
  if (file) return fs.readFileSync(file, 'utf8').trim();
  throw new Error(`Missing env ${name} (or ${name}_FILE)`);
}

function desk(v: string | undefined): 'local' | 'orgo' {
  const s = (v ?? '').trim().toLowerCase() || 'local';
  if (s !== 'local' && s !== 'orgo') throw new Error(`BILSKIRNIR_DESK must be "local" or "orgo", not ${JSON.stringify(v)}`);
  return s;
}

// plan 275 (2026-11-13): agent homes are named by their PHYSICAL path — Hermes ties a profile to the path it was
// given, and a path through the pin (~/ymir-runtime → releases/<sha>) changes at every release (profile_mismatch).
// An empty HERMES_HOME_PRIMARY is no answer either: `||`, never `??`.
const physical = (p: string) => { try { return fs.realpathSync(p); } catch { return p; } };
const hermesHome = physical(process.env.HERMES_HOME_PRIMARY || path.join(os.homedir(), '.hermes'));
const dbPath = process.env.DB_PATH ?? new URL('../../data/grokbot.db', import.meta.url).pathname;
const enginesDir = physical(process.env.ENGINES_DIR || new URL('../../data/engines', import.meta.url).pathname);

/**
 * A test hall (plan 421 part 3): NODE_ENV=test, BILSKIRNIR_TEST_HALL=1, or its database or engines folder under a temp
 * folder. A worker's scratch hall once started three gateways on the live hall's ports (8650 up), and the live hall
 * then sent a bot's messages to a stranger that refused its key.
 */
export function isTestHall(e: NodeJS.ProcessEnv, dirs: string[]): boolean {
  if (e.NODE_ENV === 'test' || e.BILSKIRNIR_TEST_HALL === '1') return true;
  const temps = [...new Set([os.tmpdir(), e.TMPDIR ?? '', '/tmp', '/var/tmp'].filter(Boolean).map(physical))];
  return dirs.some((d) => { const r = physical(d); return temps.some((t) => r === t || r.startsWith(t + path.sep)); });
}

/**
 * Where a hall's own gateways start counting ports. ENGINE_PORT_BASE always wins. The live hall counts from 8650; a test
 * hall never does: it counts from a base of its own in 39000-54980, chosen by its engines folder, so two test halls
 * rarely meet either (and when they do, the port check moves the later one).
 */
export function enginePortBaseFor(e: NodeJS.ProcessEnv, dirs: { db: string; engines: string }): number {
  const set = Number(e.ENGINE_PORT_BASE);
  if (e.ENGINE_PORT_BASE && Number.isInteger(set) && set > 0 && set < 65000) return set;
  if (!isTestHall(e, [dirs.db, dirs.engines])) return 8650;
  let h = 0;
  for (const ch of dirs.engines) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 39000 + (h % 800) * 20;
}

/** NAME=value from a dotenv file (quotes stripped); null when the file or the name is missing. */
function dotenvValue(file: string, name: string): string | null {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  let out: string | null = null;
  for (const line of text.split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m || m[1] !== name) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out = v;
  }
  return out;
}

/**
 * The address of the primary bot's gateway: the one its own Hermes home runs. The home's `.env` names the port its
 * gateway listens on (API_SERVER_PORT), so that is where the hall talks. HERMES_URL counts only when the home names no
 * port. On one machine the hall's HERMES_URL said 8642, the machine's own Hermes, while the primary's home ran its
 * gateway on 8649: the panel showed the home's model and the other agent answered her chat (one engine, not two).
 */
export function primaryUrlFor(e: NodeJS.ProcessEnv, home: string): { url: string; mismatch: string | null } {
  const given = (e.HERMES_URL ?? '').trim().replace(/\/+$/, '');
  const port = Number(dotenvValue(path.join(home, '.env'), 'API_SERVER_PORT'));
  if (!Number.isInteger(port) || port <= 0 || port >= 65536) return { url: given || 'http://127.0.0.1:8642', mismatch: null };
  const url = `http://127.0.0.1:${port}`;
  let same = !given;
  try { const g = new URL(given); same = same || (/^(127\.0\.0\.1|localhost|\[::1\])$/.test(g.hostname) && Number(g.port || 80) === port); } catch { /* not a URL */ }
  return { url, mismatch: same ? null : `HERMES_URL is ${given}, but the primary's own Hermes home (${home}) runs its gateway on port ${port}; the hall talks to ${url}` };
}
const primary = primaryUrlFor(process.env, hermesHome);
if (primary.mismatch) console.warn(`[engine] ${primary.mismatch}`);

export const env = {
  port: Number(process.env.PORT ?? 8787),
  appUrl: process.env.APP_URL ?? 'http://localhost:5173',
  /** The address another device reaches the hall by (a private-network or tunnel HTTPS name); sign-in links use it. */
  publicUrl: (process.env.BILSKIRNIR_PUBLIC_URL ?? '').trim().replace(/\/+$/, ''),
  /** Public URL of this server, used for OAuth callbacks. */
  serverUrl: process.env.SERVER_URL ?? `http://localhost:${process.env.PORT ?? 8787}`,
  /** Needed only on the xAI voice road (BILSKIRNIR_VOICE=xai) and for X search; the house road runs without it. */
  xaiKey: (process.env.BILSKIRNIR_VOICE ?? 'house').trim().toLowerCase() === 'xai' ? req('XAI_API_KEY') : (process.env.XAI_API_KEY ?? ''),
  xaiModel: process.env.XAI_MODEL ?? 'grok-4.7',
  /** Composio is an optional integration: empty or `unset` means it is off, never that the hall cannot start. */
  composioKey: process.env.COMPOSIO_API_KEY || 'unset',
  /** Only needed when BILSKIRNIR_DESK=orgo. */
  orgoKey: (() => { try { return secret('ORGO_API_KEY'); } catch { return ''; } })(),
  /**
   * Which computer the agents work on: `local` (default) is the hall's own desk, a container on this
   * machine started by house/desk.sh; `orgo` is an Orgo cloud computer (ORGO_API_KEY + ORGO_COMPUTER_ID).
   */
  desk: desk(process.env.BILSKIRNIR_DESK),
  sessionSecret: req('SESSION_SECRET'),
  devLogin: process.env.DEV_LOGIN === '1',
  /** Ymir runs this app on the operator's own machine: no sign-in. Set to the operator's email to enter as them. */
  localOperator: (process.env.LOCAL_OPERATOR ?? '').trim(),
  /** Loopback by default — a local app is never a public door (Ymir RULES/24). */
  host: process.env.HOST || '127.0.0.1',
  dbPath,

  // ---- Hermes engine ----
  /** The `hermes` CLI used to start a gateway for each extra bot. */
  hermesBin: process.env.HERMES_BIN ?? 'hermes',
  /**
   * The primary bot's Hermes home, and the gateway that home runs (its .env's API_SERVER_PORT; HERMES_URL only when the
   * home names none). One engine: the panel reads this home, a chosen model is written here, and the chat goes there.
   */
  hermesHome,
  hermesUrl: primary.url,
  hermesKey: process.env.HERMES_KEY ?? '',
  /** Where each extra bot's own Hermes home lives. Must be outside ~/.hermes so it is a separate tenant. */
  enginesDir,
  /** The first port a managed bot's gateway may take: 8650 for the live hall, a base of its own for a test hall. */
  enginePortBase: enginePortBaseFor(process.env, { db: dbPath, engines: enginesDir }),
  /** A test hall (temp folders or NODE_ENV=test): it stops the gateways it started when it stops. */
  testHall: isTestHall(process.env, [dbPath, enginesDir]),
  /** URL the Hermes gateways use to reach this server's MCP endpoint. */
  mcpBaseUrl: (process.env.MCP_BASE_URL ?? `http://127.0.0.1:${process.env.PORT ?? 8787}`).replace(/\/+$/, ''),
  /** Extra MCP servers every managed bot gets, as a JSON object of Hermes `mcp_servers` entries (e.g. X's XMCP). */
  extraMcpServers: process.env.EXTRA_MCP_SERVERS ?? '',
  // ---- the pi engine (plan 259 §15.7): one `pi --mode rpc` per conversation ----
  /** The `pi` CLI. A bare name is looked up on PATH. */
  piBin: process.env.PI_BIN || 'pi',
  /** Where each pi agent's folder lives (its sign-in links, settings, sessions and workspace). */
  piDir: physical(process.env.PI_ENGINES_DIR || new URL('../../data/pi', import.meta.url).pathname),
  /** pi's own config folder, whose sign-ins and providers every pi agent of the hall shares. */
  piAgentSource: process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), '.pi', 'agent'),
  /** A conversation's pi stops after this long without a message (plan 259 §15.7: a quiet hour). */
  piIdleMs: Math.max(5_000, Number(process.env.BILSKIRNIR_PI_IDLE_MS ?? 3_600_000) || 3_600_000),
  primaryBotName: process.env.PRIMARY_BOT_NAME || 'unnamed',
  primaryBotLabel: process.env.PRIMARY_BOT_LABEL || '',

  // ---- the one shared computer ----
  /** The Orgo computer every bot works on (one screen each). Empty = legacy one-box-per-user mode is not supported. */
  orgoComputerId: process.env.ORGO_COMPUTER_ID ?? '',
  /** This server runs on that computer, so shell commands run locally instead of through Orgo's API. */
  localBox: process.env.HQ_LOCAL === '1',
  /**
   * DevTools URL of a Chrome that already runs on the default screen and belongs to the primary bot
   * (e.g. http://127.0.0.1:9333). When set, we never start or stop that screen's Chrome ourselves.
   */
  primaryCdpUrl: process.env.PRIMARY_CDP_URL ?? '',
  /** Bots that can each have a screen (Orgo allows four screens on one Linux computer). */
  maxBots: Number(process.env.MAX_BOTS ?? 4),
  /** Comma-separated emails allowed to sign in; empty = anyone who can reach the app. */
  allowedEmails: (process.env.ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
};

// plan 396 rank 1: refuse to boot, before anything is opened, when no-sign-in mode would listen beyond this machine.
const refusal = bootRefusal(env.host, env.localOperator);
if (refusal) throw new Error(refusal);
