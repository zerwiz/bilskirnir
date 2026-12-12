// The browser hand (plan 259 §15.9 track D, item 1): Ymir's `agent-browser` skill, as one tool a thread can use.
//
// - Each action is one step in the thread (the tool row), and the page the agent sees is drawn in the right sidebar's
//   Preview tab (a picture after every step, the address, the steps).
// - Loopback only: agent-browser's daemon and the browser's DevTools port listen on 127.0.0.1; the hall never starts
//   its dashboard or stream, never connects it to a browser elsewhere, and opens only http(s) addresses.
// - A clean browser per agent by default (its own profile beside the hall's data, signed in nowhere). The operator's
//   signed-in profile (BILSKIRNIR_BROWSER_SIGNED_IN_PROFILE) is used only on a site he allowed by his own tap, one
//   site at a time; leaving that site closes the signed-in browser.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { db, now } from './db.js';
import { hub } from './lib/hub.js';

db.exec(`CREATE TABLE IF NOT EXISTS hands_grants (
  bot_id TEXT NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL, granted_at INTEGER NOT NULL,
  PRIMARY KEY (bot_id, kind, scope)
)`);

export const grants = {
  has: (botId: string, kind: string, scope: string) => !!db.prepare('SELECT 1 FROM hands_grants WHERE bot_id=? AND kind=? AND scope=?').get(botId, kind, scope),
  give: (botId: string, kind: string, scope: string) => db.prepare('INSERT OR REPLACE INTO hands_grants(bot_id,kind,scope,granted_at) VALUES (?,?,?,?)').run(botId, kind, scope, now()),
  take: (botId: string, kind: string, scope: string) => db.prepare('DELETE FROM hands_grants WHERE bot_id=? AND kind=? AND scope=?').run(botId, kind, scope).changes > 0,
  list: (botId: string, kind: string) => (db.prepare('SELECT scope FROM hands_grants WHERE bot_id=? AND kind=? ORDER BY scope').all(botId, kind) as any[]).map((r) => String(r.scope)),
};

export const BROWSER_ACTIONS = ['open', 'snapshot', 'click', 'fill', 'type', 'press', 'scroll', 'back', 'forward', 'reload', 'read', 'close'] as const;
export type BrowserAction = typeof BROWSER_ACTIONS[number];

export interface Step { n: number; action: string; target: string; ok: boolean; at: number; said?: string }
export interface Preview { kind: 'browser' | 'desktop'; url: string; title: string; at: number; shot: string | null; signedIn: boolean; steps: Step[]; error?: string }

const previews = new Map<string, Preview>();
export const previewOf = (botId: string) => previews.get(botId) ?? null;
/** The desktop hand shares the Preview tab: the last thing either hand saw is drawn. */
export const setPreview = (botId: string, p: Preview) => previews.set(botId, p);

const bin = () => process.env.BILSKIRNIR_AGENT_BROWSER || 'agent-browser';
const signedInProfile = () => (process.env.BILSKIRNIR_BROWSER_SIGNED_IN_PROFILE ?? '').trim();

export function handsDirFor(dataDir: string, botId: string) { return path.join(dataDir, 'hands', botId); }

/** One agent-browser call, its JSON answer read. */
function ab(args: string[], timeoutMs = 60_000): Promise<{ ok: boolean; data: any; error: string }> {
  const env = { ...process.env };
  if (process.env.BILSKIRNIR_BROWSER_EXECUTABLE) env.AGENT_BROWSER_EXECUTABLE_PATH = process.env.BILSKIRNIR_BROWSER_EXECUTABLE;
  return new Promise((resolve) => {
    execFile(bin(), [...args], { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env }, (err, stdout, stderr) => {
      const line = String(stdout ?? '').trim().split('\n').filter((l) => l.startsWith('{')).pop();
      if (line) {
        try { const j = JSON.parse(line); return resolve({ ok: !!j.success, data: j.data ?? {}, error: j.error ? String(j.error) : '' }); } catch { /* fall through */ }
      }
      const why = (err as any)?.code === 'ENOENT' ? `agent-browser is not installed here (${bin()}); install it with: npm i -g agent-browser` : (String(stderr || err?.message || 'no answer').trim().split('\n').pop() ?? '');
      resolve({ ok: false, data: {}, error: why.slice(0, 400) });
    });
  });
}

const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };

/** What the agent asked, checked: only http(s) addresses, a short target, no flags smuggled in. */
export function checkStep(a: { action?: string; url?: string; target?: string; text?: string }): { error?: string; action?: BrowserAction } {
  const action = String(a.action ?? '') as BrowserAction;
  if (!BROWSER_ACTIONS.includes(action)) return { error: `Unknown browser action "${a.action}". Use one of: ${BROWSER_ACTIONS.join(', ')}.` };
  if (action === 'open') {
    let u: URL;
    try { u = new URL(String(a.url ?? '')); } catch { return { error: 'open needs a full address, like https://example.com.' }; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: `Only http and https pages are opened, not ${u.protocol}` };
  }
  if (['click', 'fill', 'type'].includes(action) && !String(a.target ?? '').trim()) return { error: `${action} needs a target: a ref from the snapshot (like @e3) or a CSS selector.` };
  if (String(a.target ?? '').startsWith('-')) return { error: 'A target cannot start with "-".' };
  return { action };
}

export interface BrowserCtx { botId: string; userId: string; dataDir: string; askSignedIn: (host: string) => Promise<boolean> }

/** Run one step of the browser hand. Returns the words for the agent and a one-line summary for the thread. */
export async function browserStep(a: any, ctx: BrowserCtx): Promise<{ output: string; summary: string }> {
  const chk = checkStep(a);
  if (chk.error) return { output: chk.error, summary: 'Refused' };
  const action = chk.action!;
  const dir = handsDirFor(ctx.dataDir, ctx.botId);
  fs.mkdirSync(path.join(dir, 'browser'), { recursive: true });
  const prev = previews.get(ctx.botId);
  let signedIn = !!a.signed_in || (prev?.signedIn ?? false);
  if (action === 'open' && !a.signed_in) signedIn = false;

  if (signedIn && action === 'open') {
    const host = hostOf(a.url);
    if (!signedInProfile()) return { output: 'His signed-in browser is not set up for the hall (BILSKIRNIR_BROWSER_SIGNED_IN_PROFILE is not set). Use the clean browser, or ask him to set it up.', summary: 'Signed-in browser not set' };
    if (!grants.has(ctx.botId, 'browser-signed-in', host)) {
      const yes = await ctx.askSignedIn(host);
      if (!yes) return { output: `He did not allow his signed-in browser on ${host}. Nothing was opened. Do not ask again unless he does.`, summary: `Not allowed on ${host}` };
      grants.give(ctx.botId, 'browser-signed-in', host);
    }
  }
  const session = signedIn ? `hall-${ctx.botId}-signed-in` : `hall-${ctx.botId}`;
  const profile = signedIn ? signedInProfile() : path.join(dir, 'browser-profile');
  const base = ['--session', session, '--profile', profile, '--json'];
  const target = String(a.target ?? '').trim();
  const args: Record<BrowserAction, string[]> = {
    open: ['open', String(a.url)], snapshot: ['snapshot', '-i', '-c'], click: ['click', target], fill: ['fill', target, String(a.text ?? '')],
    type: ['type', target, String(a.text ?? '')], press: ['press', String(a.key ?? a.text ?? 'Enter')],
    scroll: ['scroll', ['up', 'down', 'left', 'right'].includes(a.direction) ? a.direction : 'down', String(Math.min(5000, Math.max(50, Number(a.pixels) || 600)))],
    back: ['back'], forward: ['forward'], reload: ['reload'], read: ['read'], close: ['close'],
  };
  const r = await ab([...base, ...args[action]]);
  const steps = [...(prev?.steps ?? [])].slice(-29);
  const step: Step = { n: (steps.at(-1)?.n ?? 0) + 1, action, target: action === 'open' ? String(a.url) : action === 'fill' || action === 'type' ? target : target || String(a.key ?? a.direction ?? ''), ok: r.ok, at: now(), said: r.ok ? undefined : r.error };
  steps.push(step);

  if (action === 'close') {
    previews.set(ctx.botId, { kind: 'browser', url: '', title: '', at: now(), shot: prev?.shot ?? null, signedIn: false, steps });
    hub.emit(ctx.userId, { type: 'hands', botId: ctx.botId });
    return { output: r.ok ? 'The browser is closed.' : `Could not close the browser: ${r.error}`, summary: 'Closed the browser' };
  }
  // where the page is now, and a picture of it for the Preview tab
  const where = await ab([...base, 'get', 'url'], 20_000);
  const title = await ab([...base, 'get', 'title'], 20_000);
  const url = String(where.data?.url ?? prev?.url ?? '');
  if (signedIn && url && !grants.has(ctx.botId, 'browser-signed-in', hostOf(url))) {
    await ab([...base, 'close'], 20_000);
    previews.set(ctx.botId, { kind: 'browser', url, title: '', at: now(), shot: prev?.shot ?? null, signedIn: false, steps });
    hub.emit(ctx.userId, { type: 'hands', botId: ctx.botId });
    return { output: `The signed-in browser left the sites he allowed (it reached ${hostOf(url)}), so it was closed. Use the clean browser there.`, summary: `Closed: left ${hostOf(url)}` };
  }
  const shot = path.join(dir, 'browser', 'latest.png');
  const pic = await ab([...base, 'screenshot', shot], 30_000);
  previews.set(ctx.botId, { kind: 'browser', url, title: String(title.data?.title ?? ''), at: now(), shot: pic.ok ? shot : prev?.shot ?? null, signedIn, steps, error: r.ok ? undefined : r.error });
  hub.emit(ctx.userId, { type: 'hands', botId: ctx.botId });

  if (!r.ok) return { output: `The browser could not ${action}: ${r.error}`, summary: `Could not ${action}` };
  const head = `Now at ${url}${title.data?.title ? ` — "${title.data.title}"` : ''}${signedIn ? ' (his signed-in browser)' : ''}.`;
  if (action === 'snapshot') return { output: `${head}\n\n${String(r.data.snapshot ?? '').slice(0, 20000)}`, summary: `Read ${hostOf(url) || 'the page'}` };
  if (action === 'read') return { output: `${head}\n\n${String(r.data.text ?? r.data.content ?? JSON.stringify(r.data)).slice(0, 20000)}`, summary: `Read ${hostOf(url) || 'the page'}` };
  const done: Record<string, string> = { open: `Opened ${hostOf(url)}`, click: `Clicked ${target}`, fill: `Filled ${target}`, type: `Typed into ${target}`, press: `Pressed ${a.key ?? 'Enter'}`, scroll: 'Scrolled', back: 'Went back', forward: 'Went forward', reload: 'Reloaded' };
  return { output: `${head} Take a snapshot to see the page's elements and their refs.`, summary: done[action] ?? action };
}
