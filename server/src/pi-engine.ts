import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, now } from './db.js';
import { env } from './env.js';
import { storedTools } from './lib/walls.js';

/**
 * The pi engine (plan 259 §15.7): a bot whose engine is 'pi' talks to one long-lived `pi --mode rpc` per conversation.
 *
 * - It starts on the conversation's first message and stops after a quiet hour (BILSKIRNIR_PI_IDLE_MS).
 * - Its session file is kept, so a pi that was stopped or killed starts again with the whole conversation.
 * - Each pi agent has a folder of its own under PI_ENGINES_DIR/<botId>: `agent/` is its pi config folder, whose
 *   sign-ins and providers are links to the machine's own pi (auth.json, models.json), with settings and MCP servers
 *   of its own; `sessions/<generation>/` holds the conversations; `workspace/` is where it works.
 * - Discovery is off (-ne): the seat's extensions, skills and prompt templates are not this agent's. Only pi's
 *   built-in MCP support is loaded, and it reaches the hall's own tools (the "hq" server) and nothing else.
 */

export interface PiEvent { type: string; [k: string]: any }
export interface PiChoice { provider: string; model: string }

/** Files of the machine's pi a hall agent shares by link: its sign-ins and its providers. Never its settings. */
const SHARED = ['auth.json', 'models.json', 'models-store.json'];

/** Provider keys a pi agent may see in its environment. None of this server's own secrets. */
const KEY_ENV = /^(ANTHROPIC|OPENAI|OPENROUTER|OPENCODE|XAI|GEMINI|GOOGLE|DEEPSEEK|GROQ|MISTRAL|TOGETHER|FIREWORKS|CEREBRAS|ZAI|MOONSHOT|NVIDIA)_[A-Z0-9_]*$/;

db.exec(`CREATE TABLE IF NOT EXISTS pi_sessions (bot_id TEXT NOT NULL, generation INTEGER NOT NULL, session_file TEXT,
  started_at INTEGER, stopped_at INTEGER, stop_reason TEXT, PRIMARY KEY (bot_id, generation))`);

export const piFolder = (botId: string) => path.join(env.piDir, botId);

/** pi's built-in tools an agent holds, from its toolsets (plan 396 rank 1): no shell and no files for a plain agent. */
export function piTools(storedValue: unknown): string[] {
  const sets = storedTools(storedValue);
  const has = (t: string) => sets === null || sets.includes(t);
  return [...(has('file') ? ['read', 'edit', 'write', 'grep', 'find', 'ls'] : []), ...(has('terminal') ? ['bash'] : [])];
}

function writePrivate(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

/** The agent's pi config folder, brought up to date. Returns its path and the workspace. */
export function writePiHome(botId: string, mcp: { url: string; token: string }): { agentDir: string; cwd: string } {
  const home = piFolder(botId);
  const agentDir = path.join(home, 'agent');
  fs.mkdirSync(agentDir, { recursive: true });
  fs.chmodSync(home, 0o700);
  for (const f of SHARED) {
    const src = path.join(env.piAgentSource, f);
    const dst = path.join(agentDir, f);
    let linked: string | null = null;
    try { linked = fs.readlinkSync(dst); } catch { /* none, or a plain file */ }
    if (linked === src) continue;
    if (!fs.existsSync(src)) continue;
    try { fs.rmSync(dst, { force: true }); } catch { /* none */ }
    fs.symlinkSync(src, dst);
  }
  // Settings of its own: pi writes the last model it used here, and that must never move the seat's own default.
  const settings = path.join(agentDir, 'settings.json');
  if (!fs.existsSync(settings)) {
    let seat: any = {};
    try { seat = JSON.parse(fs.readFileSync(path.join(env.piAgentSource, 'settings.json'), 'utf8')); } catch { /* none */ }
    const own: any = { quietStartup: true };
    for (const k of ['defaultProvider', 'defaultModel', 'defaultThinkingLevel']) if (seat?.[k] !== undefined) own[k] = seat[k];
    writePrivate(settings, JSON.stringify(own, null, 2) + '\n');
  }
  writePrivate(path.join(agentDir, 'mcp.json'), JSON.stringify({
    autoEnableCodemode: false,
    mcpServers: { hq: { url: mcp.url, headers: { Authorization: `Bearer ${mcp.token}` }, exposure: 'direct' } },
  }, null, 2) + '\n');
  const cwd = env.localBox ? `/root/grokbot/files/${botId}` : path.join(home, 'workspace');
  fs.mkdirSync(cwd, { recursive: true });
  return { agentDir, cwd };
}

const sessionRow = (botId: string, generation: number) =>
  db.prepare('SELECT * FROM pi_sessions WHERE bot_id=? AND generation=?').get(botId, generation) as any;

/** The session file this conversation lives in, if pi has written one. */
export function piSessionFile(botId: string, generation: number): string | null {
  const f = sessionRow(botId, generation)?.session_file;
  return typeof f === 'string' && f && fs.existsSync(f) ? f : null;
}

export interface SpawnSpec {
  botId: string;
  generation: number;
  agentDir: string;
  cwd: string;
  tools: string[];
  /** What the hall adds to pi's system prompt; a change restarts the session (resumed) before the next turn. */
  prompt: string;
  choice: PiChoice | null;
  thinking: string;
}

/** One running `pi --mode rpc`. */
export class PiSession {
  readonly key: string;
  readonly child: ChildProcess;
  readonly startedAt = now();
  readonly promptHash: string;
  lastUsed = now();
  busy = false;
  choice: PiChoice | null;
  thinking: string;
  exited: { code: number | null; signal: NodeJS.Signals | null } | null = null;
  private buf = '';
  private seq = 0;
  private pending = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private listeners = new Set<(e: PiEvent) => void>();
  private idle: NodeJS.Timeout | null = null;
  private stderr = '';

  constructor(readonly spec: SpawnSpec, resumeFrom: string | null) {
    this.key = `${spec.botId}:${spec.generation}`;
    this.promptHash = hash(spec.prompt);
    this.choice = spec.choice;
    this.thinking = spec.thinking;
    const sessionDir = path.join(piFolder(spec.botId), 'sessions', `g${spec.generation}`);
    fs.mkdirSync(sessionDir, { recursive: true });
    const args = [
      '--mode', 'rpc', '--agent-dir', spec.agentDir, '--session-dir', sessionDir,
      ...(resumeFrom ? ['--session', resumeFrom] : []),
      '-ne', '-e', 'builtin:mcp', '--no-skills', '--no-prompt-templates', '--no-themes', '--no-context-files', '-na', '--offline',
      // pi's --tools is an allowlist over MCP tools too: an agent with an allowlist is offered the hall's read-only fleet
      // and calls tools only if it is named there. Naming any MCP tool hides every other one, so a plain agent gets no allowlist.
      ...(spec.tools.length ? ['--tools', [...spec.tools, 'mcp__hq__fleet_status', 'mcp__hq__my_calls'].join(',')] : ['--no-builtin-tools']),
      ...(spec.choice ? ['--model', `${spec.choice.provider}/${spec.choice.model}`] : []),
      '--thinking', spec.thinking,
      ...(spec.prompt ? ['--append-system-prompt', spec.prompt] : []),
    ];
    const childEnv: Record<string, string> = {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: process.env.HOME ?? '/root',
      USER: process.env.USER ?? 'root',
      LANG: process.env.LANG ?? 'C.UTF-8',
      TERM: 'dumb',
      PI_CODING_AGENT_DIR: spec.agentDir,
    };
    for (const [k, v] of Object.entries(process.env)) if (v && KEY_ENV.test(k)) childEnv[k] = v;
    this.child = spawn(env.piBin, args, { cwd: spec.cwd, env: childEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout!.on('data', (d: Buffer) => this.read(d));
    this.child.stderr!.on('data', (d: Buffer) => { this.stderr = (this.stderr + d.toString()).slice(-4000); });
    this.child.stdin!.on('error', () => { /* pi went away; 'exit' says so */ });
    this.child.once('error', (e) => this.gone(null, null, `could not run ${env.piBin}: ${e.message}`));
    this.child.once('exit', (code, signal) => this.gone(code, signal));
  }

  get pid() { return this.child.pid ?? null; }

  /** Resident memory in MB, read from /proc; null where there is none. */
  rssMb(): number | null {
    if (!this.pid) return null;
    try {
      const m = /VmRSS:[ \t]+(\d+)[ \t]+kB/.exec(fs.readFileSync(`/proc/${this.pid}/status`, 'utf8'));
      return m ? Math.round(Number(m[1]) / 1024) : null;
    } catch { return null; }
  }

  /** Last words pi wrote on stderr, for an error message. */
  said(): string { return this.stderr.trim().split('\n').filter(Boolean).slice(-3).join(' ').slice(0, 400); }

  on(fn: (e: PiEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Send one command and wait for its response's data. */
  send(cmd: Record<string, unknown>, timeoutMs = 30_000): Promise<any> {
    if (this.exited) return Promise.reject(new Error('pi has stopped'));
    const id = `b${++this.seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`pi did not answer ${String(cmd.type)} in ${Math.round(timeoutMs / 1000)} s`)); }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.write({ ...cmd, id });
    });
  }

  /** A record that expects no response (an extension UI answer). */
  write(rec: Record<string, unknown>) {
    if (this.exited) return;
    this.child.stdin!.write(JSON.stringify(rec) + '\n');
  }

  /** Mark the session used now and (re)arm its quiet-hour stop. */
  touch() {
    this.lastUsed = now();
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => { if (!this.busy) void this.stop('idle'); else this.touch(); }, env.piIdleMs);
    this.idle.unref();
  }

  /** An orderly stop: close stdin, then SIGTERM, then SIGKILL. Resolves when the process is gone. */
  async stop(reason: string): Promise<void> {
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    db.prepare('UPDATE pi_sessions SET stopped_at=?, stop_reason=? WHERE bot_id=? AND generation=?').run(now(), reason, this.spec.botId, this.spec.generation);
    if (this.exited) return;
    const gone = new Promise<void>((r) => this.child.once('exit', () => r()));
    try { this.child.stdin!.end(); } catch { /* closed */ }
    const term = setTimeout(() => { try { this.child.kill('SIGTERM'); } catch { /* gone */ } }, 3000);
    const kill = setTimeout(() => { try { this.child.kill('SIGKILL'); } catch { /* gone */ } }, 8000);
    await gone;
    clearTimeout(term); clearTimeout(kill);
    console.log(`[pi] ${this.key}: stopped (${reason})`);
  }

  private read(d: Buffer) {
    this.buf += d.toString('utf8');
    let i: number;
    // strict JSONL: split on LF only (U+2028 and U+2029 are valid inside a record)
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      if (!line.trim()) continue;
      let rec: any;
      try { rec = JSON.parse(line); } catch { continue; }
      if (rec?.type === 'response' && typeof rec.id === 'string' && this.pending.has(rec.id)) {
        const p = this.pending.get(rec.id)!;
        this.pending.delete(rec.id);
        if (rec.success === false) p.reject(new Error(String(rec.error ?? `pi refused ${rec.command}`)));
        else p.resolve(rec.data ?? null);
        continue;
      }
      for (const fn of [...this.listeners]) { try { fn(rec); } catch (e) { console.error('[pi] listener', e); } }
    }
  }

  private gone(code: number | null, signal: NodeJS.Signals | null, why?: string) {
    if (this.exited) return;
    this.exited = { code, signal };
    if (this.idle) clearTimeout(this.idle);
    const msg = why ?? `pi stopped (${signal ? `signal ${signal}` : `exit ${code}`})${this.said() ? `: ${this.said()}` : ''}`;
    for (const p of this.pending.values()) p.reject(new Error(msg));
    this.pending.clear();
    for (const fn of [...this.listeners]) { try { fn({ type: 'bilskirnir_exit', code, signal, message: msg }); } catch { /* none */ } }
    if (sessions.get(this.key) === this) sessions.delete(this.key);
    console.log(`[pi] ${this.key}: ${msg}`);
  }
}

const hash = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

const sessions = new Map<string, PiSession>();
const opening = new Map<string, Promise<PiSession>>();

/** Every running pi of this bot (one per open conversation). */
export const piSessionsOf = (botId: string) => [...sessions.values()].filter((s) => s.spec.botId === botId);

/**
 * The conversation's pi, started (or resumed from its session file) when it is not running. A running pi whose
 * system prompt has changed is stopped and resumed with the new one, but never in the middle of a turn.
 */
export function piSession(spec: SpawnSpec): Promise<PiSession> {
  const key = `${spec.botId}:${spec.generation}`;
  const pend = opening.get(key);
  if (pend) return pend;
  const p = (async () => {
    let s = sessions.get(key);
    const stale = s && !s.busy && (s.promptHash !== hash(spec.prompt) || s.spec.tools.join(',') !== spec.tools.join(','));
    if (s && stale) { await s.stop('settings changed'); s = undefined; }
    if (s && !s.exited) return s;
    const resume = piSessionFile(spec.botId, spec.generation);
    s = new PiSession(spec, resume);
    sessions.set(key, s);
    let state: any;
    try { state = await s.send({ type: 'get_state' }, 60_000); }
    catch (e: any) { void s.stop('failed to start'); throw new Error(`${e?.message ?? e}${s.said() ? ` (${s.said()})` : ''}`); }
    db.prepare(`INSERT INTO pi_sessions(bot_id,generation,session_file,started_at,stopped_at,stop_reason) VALUES (?,?,?,?,NULL,NULL)
      ON CONFLICT(bot_id,generation) DO UPDATE SET session_file=COALESCE(excluded.session_file, pi_sessions.session_file), started_at=excluded.started_at, stopped_at=NULL, stop_reason=NULL`)
      .run(spec.botId, spec.generation, typeof state?.sessionFile === 'string' ? state.sessionFile : null, now());
    if (state?.model?.provider && state?.model?.id) s.choice = { provider: String(state.model.provider), model: String(state.model.id) };
    console.log(`[pi] ${key}: ${resume ? 'resumed' : 'started'} pid ${s.pid} on ${s.choice ? `${s.choice.provider}/${s.choice.model}` : 'pi’s default model'}`);
    s.touch();
    return s;
  })().finally(() => opening.delete(key));
  opening.set(key, p);
  return p;
}

/** Stop one conversation's pi, or every pi of the bot. */
export async function stopPi(botId: string, generation?: number, reason = 'stopped'): Promise<void> {
  await Promise.all(piSessionsOf(botId).filter((s) => generation === undefined || s.spec.generation === generation).map((s) => s.stop(reason)));
}

/** On shutdown every pi is closed; its session file keeps the conversation for the next start. */
export async function stopAllPi(reason = 'the hall stopped'): Promise<void> {
  await Promise.all([...sessions.values()].map((s) => s.stop(reason)));
}

export interface PiStatus {
  running: boolean;
  pid: number | null;
  rssMb: number | null;
  /** When the quiet-hour stop comes, if nothing more is said. */
  stopsAt: number | null;
  model: string | null;
  lastStop: { at: number; reason: string } | null;
}

/** What the Engine panel shows about this bot's pi for its open conversation. */
export function piStatus(botId: string, generation: number): PiStatus {
  const s = sessions.get(`${botId}:${generation}`);
  const row = sessionRow(botId, generation);
  return {
    running: !!s && !s.exited,
    pid: s?.pid ?? null,
    rssMb: s ? s.rssMb() : null,
    stopsAt: s && !s.busy ? s.lastUsed + env.piIdleMs : null,
    model: s?.choice ? `${s.choice.provider}/${s.choice.model}` : null,
    lastStop: !s && row?.stopped_at ? { at: row.stopped_at, reason: String(row.stop_reason ?? 'stopped') } : null,
  };
}

/** The bot is gone: its pi stops and its folder is removed. */
export async function removePi(botId: string): Promise<void> {
  await stopPi(botId, undefined, 'removed');
  db.prepare('DELETE FROM pi_sessions WHERE bot_id=?').run(botId);
  const home = piFolder(botId);
  if (path.resolve(home).startsWith(path.resolve(env.piDir) + path.sep)) fs.rmSync(home, { recursive: true, force: true });
}
