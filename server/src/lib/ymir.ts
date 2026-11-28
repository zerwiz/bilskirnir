/**
 * The house's doors, as this server reaches them. Ymir is an optional neighbour: its runtime and home are found by
 * setting or by their one documented default, and a door that is not there is said in words.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ymirHome = () => process.env.YMIR_HOME || path.join(os.homedir(), 'Documents', 'ymirhome');
export const ymirRuntime = () => process.env.YMIR_RUNTIME_DIR || path.join(os.homedir(), 'ymir-runtime');

/** A script of the runtime, or null while no release carries it. */
export function door(...parts: string[]): string | null {
  const file = path.join(ymirRuntime(), ...parts);
  return fs.existsSync(file) ? file : null;
}

export interface Ran { code: number; out: string; err: string; timedOut: boolean }

/** Run a door with arguments (never through a shell), with a time limit. */
export function run(file: string, args: string[], timeoutMs = 20_000, extraEnv: Record<string, string> = {}): Promise<Ran> {
  return new Promise((resolve) => {
    const child = execFile(file, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, ...extraEnv } }, (e: any, out, err) => {
      resolve({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, out: String(out), err: String(err), timedOut: !!e?.killed });
    });
    child.stdin?.end();
  });
}

export const lastLine = (s: string) => s.trim().split('\n').filter(Boolean).pop()?.slice(0, 240) ?? '';

/**
 * The house's TOON tables: `name[n]{a,b}:` and indented rows of quoted cells. Returns each table's rows as objects.
 * A row that cannot be read is counted in `unread`, never dropped without a word.
 */
export function parseToon(text: string): { tables: Record<string, Record<string, string>[]>; unread: number } {
  const tables: Record<string, Record<string, string>[]> = {};
  let unread = 0;
  let cols: string[] = [];
  let name = '';
  for (const line of text.split('\n')) {
    const head = /^([A-Za-z0-9_-]+)\[[^\]]*\]\{([^}]*)\}:\s*$/.exec(line);
    if (head) { name = head[1]; cols = head[2].split(',').map((c) => c.trim()); tables[name] = []; continue; }
    if (!name || !/^\s+"/.test(line)) { if (!/^\s/.test(line)) name = ''; continue; }
    try {
      const cells = JSON.parse(`[${line.trim()}]`) as unknown[];
      tables[name].push(Object.fromEntries(cols.map((c, i) => [c, String(cells[i] ?? '')])));
    } catch { unread++; }
  }
  return { tables, unread };
}
