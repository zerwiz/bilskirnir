/**
 * A hall raised on fenced ground for tests: its own database, engines folder, house home and runtime, a primary
 * engine address that answers nothing, and no desk. It never touches the machine's own agent, home or containers.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { gatewaysUnder, reapGatewaysUnder } from '../src/engine-port.js';

const SERVER = path.resolve(import.meta.dirname, '..');

export const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
});

const made: string[] = [];
// each test file clears away the folders it made itself, and nothing else — and first stops every Hermes gateway (and
// its MCP children) that was started with a home on that ground, even when a test failed (plan 421 part 3)
process.on('exit', () => {
  for (const d of made) {
    for (const pid of gatewaysUnder(d)) { try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } } }
    fs.rmSync(d, { recursive: true, force: true });
  }
});

export function ground(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hall-test-'));
  made.push(dir);
  for (const d of ['engines', 'ymirhome', 'runtime', 'hermes']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  return dir;
}

/** A stand-in for one of Ymir's doors, inside the fenced runtime. */
export function stubDoor(dir: string, rel: string, body: string): string {
  const file = path.join(dir, 'runtime', rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  return file;
}

export function hallEnv(dir: string, port: number, extra: Record<string, string> = {}): Record<string, string> {
  return {
    PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: dir,
    PORT: String(port), HOST: '127.0.0.1', SESSION_SECRET: 'test-secret', LOCAL_OPERATOR: 'operator@example.test',
    DB_PATH: path.join(dir, 'hall.db'), ENGINES_DIR: path.join(dir, 'engines'), ENGINE_PORT_BASE: '39000',
    HERMES_BIN: '/bin/false', HERMES_URL: 'http://127.0.0.1:9', HERMES_HOME_PRIMARY: path.join(dir, 'hermes'),
    YMIR_HOME: path.join(dir, 'ymirhome'), YMIR_RUNTIME_DIR: path.join(dir, 'runtime'),
    BILSKIRNIR_DESK: 'orgo', GROKBOT_NO_SCHEDULER: '1', BILSKIRNIR_BELL: '0',
    ...extra,
  };
}

export function start(env: Record<string, string>): { child: ChildProcess; said: () => string } {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: SERVER, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout!.on('data', (d) => (out += d));
  child.stderr!.on('data', (d) => (out += d));
  return { child, said: () => out };
}

export interface Hall {
  url: string; dir: string; said: () => string; stop: () => Promise<void>;
  /** The signed-in operator's session cookie, for a test that must send a request `call` would not (another content type, a stream). */
  cookie: string;
  /** A request as the signed-in operator. */
  call: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any; text: string; headers: Headers }>;
}

export async function raise(extra: Record<string, string> = {}, dir = ground()): Promise<Hall> {
  const port = await freePort();
  const { child, said } = start(hallEnv(dir, port, extra));
  const url = `http://127.0.0.1:${port}`;
  const stop = async () => {
    if (child.exitCode === null) { const gone = new Promise((r) => child.once('exit', r)); child.kill('SIGKILL'); await gone; }
    await reapGatewaysUnder(dir);
  };
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${url}/api/health`)).ok) break; } catch { /* not up yet */ }
    if (i > 150 || child.exitCode !== null) { await stop(); throw new Error(`the hall did not come up:\n${said()}`); }
    await new Promise((r) => setTimeout(r, 100));
  }
  const me = await fetch(`${url}/api/auth/me`);
  const cookie = (me.headers.get('set-cookie') ?? '').split(';')[0];
  const call: Hall['call'] = async (method, p, body) => {
    const r = await fetch(`${url}${p}`, { method, headers: { cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, body: json, text, headers: r.headers };
  };
  return { url, dir, said, stop, call, cookie };
}
