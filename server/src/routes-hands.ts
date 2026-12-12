import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { db } from './db.js';
import { requireUser, type AuthVars } from './lib/auth.js';
import { ymirRuntime } from './lib/ymir.js';
import { appendRow, emitBot, getRow, updateRow } from './store.js';
import { enqueue } from './agent/loop.js';
import { LIBRARY_ROOT } from './agent/tools.js';
import { grants, previewOf } from './hands-browser.js';
import { desktopHeld, lastDoctor, takeBackDesktop } from './hands-desktop.js';
import { hub } from './lib/hub.js';
import { box } from './box.js';
import { env } from './env.js';

/**
 * /api/hands — the agent's hands (plan 259 §15.9 track D).
 *
 * Draft blocks: a draft the agent showed (tool draft_letter) is edited by the operator in place. His edit goes back to
 * the agent as his own words; an email is handed to the house's letters gate (Ymir's `desk.sh letter hand`), which
 * shows him the exact letter and sends it only on his yes. Nothing here sends anything.
 */
export const handsApi = new Hono<AuthVars>();
handsApi.use('*', requireUser);

const ownBot = (userId: string, id: string) => db.prepare('SELECT * FROM bots WHERE id=? AND user_id=?').get(id, userId) as any;

/** The draft card at this place in this conversation, if it is the house's own and still open. */
function draftAt(userId: string, botId: string, seq: number) {
  const bot = ownBot(userId, botId);
  if (!bot) return { error: 'not found', status: 404 as const };
  const row = getRow(bot.id, seq);
  if (!row || row.body.type !== 'card' || row.body.card !== 'draft' || !row.body.house) return { error: 'not a draft block', status: 400 as const };
  return { bot, row, card: row.body };
}

interface Edit { text?: string; subject?: string; to?: string }
const clean = (e: Edit, card: { text: string; subject?: string; to: string }) => ({
  text: typeof e.text === 'string' ? e.text.slice(0, 20000) : card.text,
  subject: typeof e.subject === 'string' ? e.subject.replace(/[\r\n]+/g, ' ').slice(0, 300) : card.subject,
  to: typeof e.to === 'string' ? e.to.replace(/[\r\n]+/g, ' ').slice(0, 300) : card.to,
});

/** His edit goes back to the agent as his words; the block keeps the edited text. */
handsApi.post('/drafts/:bot/:seq/edit', async (c) => {
  const d = draftAt(c.get('user').id, c.req.param('bot'), Number(c.req.param('seq')));
  if ('error' in d) return c.json({ error: d.error }, d.status);
  const e = clean(await c.req.json<Edit>().catch(() => ({})), d.card);
  if (!e.text.trim()) return c.json({ error: 'The draft is empty.' }, 400);
  updateRow(d.bot.id, d.row.seq, { ...d.card, ...e, status: 'edited' });
  const head = [d.card.channel === 'email' ? `To: ${e.to}` : `For: ${e.to}`, e.subject ? `Subject: ${e.subject}` : ''].filter(Boolean).join('\n');
  appendRow(d.bot.id, 'message', { type: 'message', role: 'user', text: `My edit of the draft:\n\n${head}\n\n${e.text}` });
  enqueue(d.bot.id, { type: 'user', text: `[He edited your draft. His words replace yours; continue from them. Do not send anything yourself.]\n<edited_draft>\n${head}\n\n${e.text}\n</edited_draft>` });
  emitBot(d.bot.id);
  return c.json({ ok: true });
});

/** The operator closes a draft without sending it. */
handsApi.post('/drafts/:bot/:seq/discard', (c) => {
  const d = draftAt(c.get('user').id, c.req.param('bot'), Number(c.req.param('seq')));
  if ('error' in d) return c.json({ error: d.error }, d.status);
  updateRow(d.bot.id, d.row.seq, { ...d.card, status: 'discarded' });
  return c.json({ ok: true });
});

/** Run the letters gate's hand verb. Exported for the tests, which stand a fake desk in its place. */
export function handToGate(letter: string): Promise<{ handed: boolean; said: string }> {
  const door = path.join(ymirRuntime(), 'bin', 'business', 'desk.sh');
  if (!fs.existsSync(door)) return Promise.resolve({ handed: false, said: `the letters gate is not here (${door} is missing)` });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bilskirnir-letter-'));
  const file = path.join(dir, 'draft.md');
  fs.writeFileSync(file, letter, { mode: 0o600 });
  return new Promise((resolve) => {
    execFile('bash', [door, 'letter', 'hand', file, 'bilskirnir'], { timeout: 120_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      fs.rmSync(dir, { recursive: true, force: true });
      const lines = `${stdout ?? ''}\n${stderr ?? ''}`.split('\n').map((l) => l.trim()).filter(Boolean);
      const handed = !err && lines.some((l) => /\bhanded\b/.test(l));
      const said = (handed ? lines.find((l) => /\bhanded\b/.test(l)) : lines[lines.length - 1]) ?? (err ? String(err.message) : 'no answer');
      resolve({ handed, said: said.replace(/^(letters\s+|[^:]{0,24}:\s*)/, '').replace(/\s{2,}/g, ' ').slice(0, 300) });
    });
  });
}

/** An email is handed to the letters gate, which shows him the exact letter and sends it only on his yes. */
handsApi.post('/drafts/:bot/:seq/hand', async (c) => {
  const d = draftAt(c.get('user').id, c.req.param('bot'), Number(c.req.param('seq')));
  if ('error' in d) return c.json({ error: d.error }, d.status);
  if (d.card.channel !== 'email') return c.json({ error: 'Only an email goes through the letters gate.' }, 400);
  if (d.card.status === 'handed') return c.json({ error: 'This draft was already handed to the letters gate.' }, 409);
  const e = clean(await c.req.json<Edit>().catch(() => ({})), d.card);
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(e.to.trim())) return c.json({ error: 'The To line needs one email address.' }, 400);
  if (!e.subject?.trim()) return c.json({ error: 'The letter needs a subject.' }, 400);
  if (!e.text.trim()) return c.json({ error: 'The letter is empty.' }, 400);
  const r = await handToGate(`To: ${e.to.trim()}\nSubject: ${e.subject.trim()}\n\n${e.text}\n`);
  updateRow(d.bot.id, d.row.seq, { ...d.card, ...e, status: r.handed ? 'handed' : d.card.status, gate: r.handed ? r.said : `Not handed: ${r.said}` });
  if (r.handed) enqueue(d.bot.id, { type: 'user', text: `[He handed your draft to the letters gate${e.text !== d.card.text ? ', with his edits' : ''}. It is shown to him there and sent only on his yes. Do not send it yourself.]` });
  return c.json({ ok: r.handed, said: r.said }, r.handed ? 200 : 502);
});

// ---------- files: a path in a reply, opened in the Files tab ----------
//
// A reply may name a file by its absolute path (an image, a report). The hall shows it inline or in the right
// sidebar's Files tab, read from one of three places only, each by its own reader:
//   - the agent's own shelf on its computer (/root/grokbot/files/<agent>/…), as the Library reads it;
//   - the home, through Skrymir (Hlidskjalf's /api/file on loopback), never a second reader of the home;
//   - the hands' own pictures (a browser page or a screen the agent's hands took), kept beside the hall's data.
// Anything else is refused by name. Links are followed before a path is checked.

export const handsDir = () => path.join(path.dirname(env.dbPath), 'hands');
const skrymir = () => (process.env.BILSKIRNIR_SKRYMIR_URL ?? `http://127.0.0.1:${process.env.HLIDSKJALF_PORT ?? 3889}`).replace(/\/+$/, '');
const homeDir = () => process.env.YMIR_HOME || path.join(os.homedir(), 'Documents', 'ymirhome');
const IMAGE: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const MAX_FILE = 4 * 1024 * 1024;
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

type Where = 'shelf' | 'home' | 'hands';
interface Found { where: Where; full: string; rel: string }

/** Where an absolute path lives, or null when the hall does not read there. Plain text checks only; links are followed by each reader. */
function place(botId: string, raw: string): Found | null {
  const p = path.posix.normalize(String(raw ?? '').trim());
  if (!p.startsWith('/') || /[\0\n\r]/.test(p) || p.split('/').includes('..')) return null;
  const shelf = `${LIBRARY_ROOT}/${botId}/`;
  if (p.startsWith(shelf)) return { where: 'shelf', full: p, rel: p.slice(shelf.length) };
  const hands = path.join(handsDir(), botId) + '/';
  // the browser hand's own profile (cookies, storage) is never shown
  if (p.startsWith(hands)) return p.slice(hands.length).split('/')[0] === 'browser-profile' ? null : { where: 'hands', full: p, rel: p.slice(hands.length) };
  const home = homeDir().replace(/\/+$/, '') + '/';
  if (p.startsWith(home)) return { where: 'home', full: p, rel: p.slice(home.length) };
  return null;
}

/** Bytes from the agent's shelf or the hands' pictures; links followed, then the real path checked against its root. */
async function bytesOf(botId: string, f: Found): Promise<Buffer | null> {
  if (f.where === 'hands' || (f.where === 'shelf' && box.local)) {
    const root = f.where === 'hands' ? path.join(handsDir(), botId) : `${LIBRARY_ROOT}/${botId}`;
    try {
      const real = fs.realpathSync(f.full);
      if (!real.startsWith(fs.realpathSync(root) + '/') || !fs.statSync(real).isFile() || fs.statSync(real).size > MAX_FILE) return null;
      return fs.readFileSync(real);
    } catch { return null; }
  }
  if (f.where !== 'shelf') return null;
  const root = `${LIBRARY_ROOT}/${botId}`;
  const r = await box.bash(`root=$(realpath -e ${shq(root)}) && f=$(realpath -e ${shq(f.full)}) && case "$f" in "$root"/*) [ -f "$f" ] && [ $(stat -c %s "$f") -le ${MAX_FILE} ] && base64 -w0 "$f" ;; *) exit 3 ;; esac`, 60).catch(() => null);
  return r && r.exit_code === 0 ? Buffer.from(r.output.trim(), 'base64') : null;
}

const notShown = (p: string) => `Not shown: ${p} is outside what the hall reads (this agent's shelf, the home through Skrymir, the hands' own pictures).`;

/** What a path is, for the Files tab: text (with its body), an image (with its address), or why it is not shown. */
handsApi.get('/file', async (c) => {
  const bot = ownBot(c.get('user').id, c.req.query('bot') ?? '');
  if (!bot) return c.json({ error: 'not found' }, 404);
  const asked = c.req.query('path') ?? '';
  const f = place(bot.id, asked);
  if (!f) return c.json({ path: asked, state: 'refused', error: notShown(asked) });
  const ext = path.extname(f.full).toLowerCase();
  const raw = `/api/hands/file/raw?bot=${encodeURIComponent(bot.id)}&path=${encodeURIComponent(f.full)}`;
  if (f.where === 'home') {
    if (IMAGE[ext]) return c.json({ path: f.full, where: f.where, state: 'refused', error: 'Skrymir reads the home as text; a picture in the home is not shown here.' });
    // the link check Skrymir does not make: the real path must stay in the home
    try {
      const real = fs.realpathSync(f.full);
      if (!real.startsWith(fs.realpathSync(homeDir()) + '/')) return c.json({ path: f.full, state: 'refused', error: notShown(f.full) });
    } catch { return c.json({ path: f.full, where: f.where, state: 'missing', error: 'No such file in the home.' }); }
    try {
      const r = await fetch(`${skrymir()}/api/file?path=${encodeURIComponent(f.rel)}`, { signal: AbortSignal.timeout(5000) });
      const j: any = await r.json();
      if (j.error) return c.json({ path: f.full, where: f.where, state: 'refused', error: `Skrymir: ${j.error}` });
      return c.json({ path: f.full, where: f.where, state: 'ok', kind: /\.(md|markdown)$/i.test(f.full) ? 'markdown' : 'text', size: j.size, body: j.body ?? '', note: j.note });
    } catch (e: any) {
      return c.json({ path: f.full, where: f.where, state: 'down', error: `Skrymir does not answer at ${skrymir()} (${e?.cause?.code ?? e?.name ?? 'no answer'}). Start Hlidskjalf to read the home.` });
    }
  }
  if (IMAGE[ext]) return c.json({ path: f.full, where: f.where, state: 'ok', kind: 'image', src: raw });
  const buf = await bytesOf(bot.id, f);
  if (!buf) return c.json({ path: f.full, where: f.where, state: 'missing', error: 'No such file there, or it is too large to show (4 MB).' });
  if (buf.subarray(0, 8000).includes(0)) return c.json({ path: f.full, where: f.where, state: 'ok', kind: 'binary', size: buf.length, src: raw });
  return c.json({ path: f.full, where: f.where, state: 'ok', kind: /\.(md|markdown)$/i.test(f.full) ? 'markdown' : 'text', size: buf.length, body: buf.toString('utf8').slice(0, 512 * 1024) });
});

/** The bytes of an image (or a file to download) from the agent's shelf or the hands' pictures. Never from the home. */
handsApi.get('/file/raw', async (c) => {
  const bot = ownBot(c.get('user').id, c.req.query('bot') ?? '');
  if (!bot) return c.json({ error: 'not found' }, 404);
  const f = place(bot.id, c.req.query('path') ?? '');
  if (!f || f.where === 'home') return c.json({ error: 'not shown' }, 404);
  const buf = await bytesOf(bot.id, f);
  if (!buf) return c.json({ error: 'not found' }, 404);
  const type = IMAGE[path.extname(f.full).toLowerCase()];
  return c.body(new Uint8Array(buf), 200, {
    'content-type': type ?? 'application/octet-stream',
    ...(type ? {} : { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(f.full))}` }),
    'x-content-type-options': 'nosniff',
    // an SVG opened on its own runs nothing and reaches nothing
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
    'cache-control': 'private, max-age=60',
  });
});

// ---------- preview: what the browser hand sees (plan 259 §15.10's Preview tab) ----------

handsApi.get('/preview', (c) => {
  const bot = ownBot(c.get('user').id, c.req.query('bot') ?? '');
  if (!bot) return c.json({ error: 'not found' }, 404);
  const p = previewOf(bot.id);
  const signedInOn = grants.list(bot.id, 'browser-signed-in');
  const desktop = { held: desktopHeld(bot.id), ...(lastDoctor() ?? {}) };
  if (!p) return c.json({ state: 'none', signedInOn, desktop });
  const shot = p.shot ? `/api/hands/file/raw?bot=${encodeURIComponent(bot.id)}&path=${encodeURIComponent(p.shot)}&v=${p.at}` : null;
  return c.json({ state: p.url ? 'live' : 'closed', ...p, shot, signedInOn, desktop });
});

/** He takes back a site he allowed for his signed-in browser. */
handsApi.delete('/grants/:bot/browser-signed-in/:site', (c) => {
  const bot = ownBot(c.get('user').id, c.req.param('bot'));
  if (!bot) return c.json({ error: 'not found' }, 404);
  return c.json({ ok: grants.take(bot.id, 'browser-signed-in', c.req.param('site').toLowerCase()) });
});

/** He takes his desktop back. The agent's next desktop action asks him again. */
handsApi.delete('/grants/:bot/desktop', (c) => {
  const user = c.get('user');
  const bot = ownBot(user.id, c.req.param('bot'));
  if (!bot) return c.json({ error: 'not found' }, 404);
  const taken = takeBackDesktop(bot.id);
  hub.emit(user.id, { type: 'hands', botId: bot.id });
  return c.json({ ok: true, taken, said: taken ? 'The desktop is yours again.' : 'The desktop is already yours.' });
});
