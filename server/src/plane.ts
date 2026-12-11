/**
 * The plane (plan 259 §15, track A), read through its contract (the Bilskirnir plane API, by track B): loopback only,
 * a bearer token read from a file in the operator's home, four seconds to answer. A plane that is not set and a plane
 * that does not answer are told apart, and neither is ever shown as empty.
 */
import fs from 'node:fs';

export type PlaneState = 'live' | 'not-set' | 'down';
export type PlaneAnswer<T> = { state: 'live'; data: T } | { state: 'not-set' | 'down'; why: string };

const TIMEOUT_MS = 4_000;

/** The plane's address, only when it is on this machine's loopback. */
export function planeUrl(): string | null {
  const raw = (process.env.BILSKIRNIR_PLANE_URL ?? '').trim().replace(/\/+$/, '');
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) ? raw : null;
  } catch { return null; }
}

function token(): string | null {
  const f = (process.env.BILSKIRNIR_PLANE_TOKEN_FILE ?? '').trim();
  if (!f) return null;
  try { return fs.readFileSync(f, 'utf8').trim() || null; } catch { return null; }
}

/** GET a plane route under /api/v1 (or, with `root`, at the plane's root, as `/health` is). */
export async function planeGet<T>(route: string, root = false): Promise<PlaneAnswer<T>> {
  const base = planeUrl();
  if (!base) {
    return { state: 'not-set', why: process.env.BILSKIRNIR_PLANE_URL ? 'the plane’s address is not on this machine’s loopback, so it is not used' : 'the plane is not running yet' };
  }
  const t = token();
  try {
    const r = await fetch(`${base}${root ? '' : '/api/v1'}${route}`, { headers: t ? { authorization: `Bearer ${t}` } : {}, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) {
      const body = await r.json().catch(() => null) as { error?: { message?: string } } | null;
      return { state: 'down', why: `the plane answered ${r.status}${body?.error?.message ? `: ${body.error.message}` : ''}` };
    }
    return { state: 'live', data: await r.json() as T };
  } catch (e: any) {
    return { state: 'down', why: e?.name === 'TimeoutError' ? 'the plane did not answer within 4 seconds' : 'the plane is not answering' };
  }
}

/** The fields of a thread the Library shows. */
export interface ThreadRef {
  id: string; title: string; state: string; place: string | null; updated_at?: string | null; purpose?: string | null;
  pr?: { number: number; url: string; state: string; checks?: string } | null;
}
