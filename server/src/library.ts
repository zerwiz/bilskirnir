/**
 * The Library over the house (plan 259 §15.13 and §15.14): the home's plan ledgers, docs, machines' plans, worker
 * reports, the decisions ledger and the helm's questions, and the house's own fix notes, runbooks and feature pages,
 * read in place, by path, never copied, and never written.
 *
 * It keeps Skrymir's rules (Hlidskjalf's `/api/files` and `/api/file`): one folder level per request, dot entries,
 * `.git`, the home's key shelf and the vault are never listed or read, and a file over 512 KB is not sent. It is narrower
 * than Skrymir: only the shelves below are open, and a link is followed before it is checked, so a link inside a
 * shelf cannot lead outside it.
 *
 * Who sees what: the operator sees every shelf. Anyone else sees only the realms whose place Gimlé's access list
 * (`$YMIR_HOME/hodd/identity/gimle-access.yaml`) gives them, and none of the house-wide shelves.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { env } from './env.js';
import { ymirHome, ymirRuntime } from './lib/ymir.js';

export type Base = 'home' | 'house';

export interface Shelf {
  id: string;
  label: string;
  /** What the shelf holds, in one line. */
  about: string;
  base: Base;
  /** Glob segments from the base (`*` matches within one segment). A path inside a match is on the shelf. */
  patterns: string[][];
  /** House-wide: only the operator sees it. Realm shelves are seen by those the access list gives the realm. */
  house: boolean;
  /** How a folder on this shelf is ordered. */
  order: 'name' | 'recent';
}

const seg = (p: string) => p.split('/');

export const SHELVES: Shelf[] = [
  { id: 'plans', label: 'Plans', about: 'every realm’s plan ledger and its plans', base: 'home', house: false, order: 'name',
    patterns: [seg('svartalfaheim/*/plans'), seg('svartalfaheim/*/projects/*/plans'), seg('svartalfaheim/*/workspace/*/plans')] },
  { id: 'todo', label: 'To-do', about: 'his one list, read where it lies, and the voice ledger beside it', base: 'home', house: true, order: 'name',
    patterns: [seg('life/personal/me/todo.md'), seg('state/voice/todos.jsonl')] },
  { id: 'docs', label: 'Docs', about: 'the home’s documents', base: 'home', house: true, order: 'name', patterns: [seg('hodd/docs')] },
  { id: 'audits', label: 'Council audits', about: 'each council’s ruling and the build queue', base: 'home', house: true, order: 'recent', patterns: [seg('hodd/docs/audits')] },
  { id: 'machines', label: 'Machines’ plans', about: 'the plans kept per machine', base: 'home', house: true, order: 'name', patterns: [seg('hodd/machines/*/plans')] },
  { id: 'reports', label: 'Worker reports', about: 'what each worker reported', base: 'home', house: true, order: 'recent', patterns: [seg('state/eindri-reports')] },
  { id: 'questions', label: 'Questions for the helm', about: 'questions the workers filed', base: 'home', house: true, order: 'recent', patterns: [seg('state/eindri-questions')] },
  { id: 'decisions', label: 'Decisions', about: 'the decisions ledger: open, then answered', base: 'home', house: true, order: 'recent',
    patterns: [seg('state/*.decision'), seg('state/decisions')] },
  { id: 'retired', label: 'Retired branches', about: 'what was deleted, with its last commit', base: 'home', house: true, order: 'recent', patterns: [seg('hodd/data/retired-branches*')] },
  { id: 'memory', label: 'Memory ledger', about: 'the top programs per seat over time', base: 'home', house: true, order: 'recent', patterns: [seg('state/ward/mem-ledger.jsonl')] },
  { id: 'canary', label: 'Canary', about: 'every link of the fleet’s road, proven each hour, and the first broken one', base: 'home', house: true, order: 'recent', patterns: [seg('state/canary')] },
  { id: 'groa', label: 'Gróa’s faults', about: 'what the update loop found wrong, run by run', base: 'home', house: true, order: 'recent', patterns: [seg('state/groa/faults')] },
  { id: 'fixes', label: 'Fix notes', about: 'every fault the house found and how it was mended', base: 'house', house: true, order: 'name', patterns: [seg('docs/fixes')] },
  { id: 'runbooks', label: 'Runbooks', about: 'how the house is run', base: 'house', house: true, order: 'name', patterns: [seg('docs/runbooks')] },
  { id: 'features', label: 'Features', about: 'the feature catalogue, a page per feature', base: 'house', house: true, order: 'name', patterns: [seg('FEATURES.md'), seg('docs/features')] },
];

/** The first page (plan 259 §15.13). */
export const START_PAGE = 'home/hodd/docs/2026-12-11-what-we-found.md';
/** Skrymir's limit for one file. */
export const MAX_BYTES = 512 * 1024;

const baseDir = (b: Base) => (b === 'home' ? ymirHome() : ymirRuntime());

function realBase(b: Base): string | null {
  try { return fs.realpathSync(baseDir(b)); } catch { return null; }
}

// ---------- who is reading ----------

/** Who is reading: the operator, or someone with these realms (folders) and these places (Gimlé's names, normalised). */
export interface Viewer { operator: boolean; realms: Set<string>; places: Set<string> }

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function readYaml(rel: string): any {
  try { return YAML.parse(fs.readFileSync(path.join(ymirHome(), rel), 'utf8')) ?? {}; } catch { return {}; }
}

/** The operator, by the hall's own operator address or the home's operator file; anyone else by Gimlé's access list. */
export function viewerFor(email: string): Viewer {
  const e = email.trim().toLowerCase();
  const op = readYaml('hodd/identity/operator.yaml');
  const opMails = [env.localOperator, ...Object.entries(op).filter(([k, v]) => /^email/.test(k) && typeof v === 'string').map(([, v]) => v as string)]
    .map((m) => m.trim().toLowerCase()).filter(Boolean);
  if (e && opMails.includes(e)) return { operator: true, realms: new Set(), places: new Set() };
  const access = readYaml('hodd/identity/gimle-access.yaml');
  const places = new Set<string>();
  for (const p of Array.isArray(access.people) ? access.people : []) {
    if (String(p?.email ?? '').trim().toLowerCase() !== e) continue;
    for (const c of Object.keys(p?.companies ?? {})) places.add(norm(c));
  }
  // A place is a realm folder under svartalfaheim/, matched by name without case or punctuation.
  const realms = new Set<string>();
  try {
    for (const d of fs.readdirSync(path.join(ymirHome(), 'svartalfaheim'))) if (places.has(norm(d))) realms.add(d);
  } catch { /* no realms */ }
  return { operator: false, realms, places };
}

// ---------- paths ----------

const globRe = (g: string) => new RegExp(`^${g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);

/** The shelf a base-relative path sits on (the deepest pattern wins: audits before docs), or null. */
export function shelfOf(base: Base, rel: string): Shelf | null {
  const parts = rel.split('/');
  let best: { s: Shelf; n: number } | null = null;
  for (const s of SHELVES) {
    if (s.base !== base) continue;
    for (const p of s.patterns) {
      if (parts.length < p.length) continue;
      if (p.every((g, i) => globRe(g).test(parts[i])) && (!best || p.length > best.n)) best = { s, n: p.length };
    }
  }
  return best?.s ?? null;
}

/** Skrymir's hidden shelves: never listed, never read. */
function hidden(base: Base, rel: string): boolean {
  const parts = rel.split('/');
  if (parts.some((p) => p.startsWith('.'))) return true;
  if (base !== 'home') return false;
  const shelves = ['hodd/secrets', 'vault'];
  const mnt = process.env.YMIR_VAULT_MNT ?? path.join(os.homedir(), 'Vault');
  const r = path.relative(ymirHome(), path.resolve(mnt));
  if (r && !r.startsWith('..') && !path.isAbsolute(r)) shelves.push(r);
  return shelves.some((h) => rel === h || rel.startsWith(`${h}/`));
}

function mayRead(v: Viewer, base: Base, rel: string): boolean {
  if (!rel || hidden(base, rel)) return false;
  const s = shelfOf(base, rel);
  if (!s) return false;
  if (v.operator) return true;
  if (s.house) return false;
  const realm = rel.split('/')[1];
  return v.realms.has(realm);
}

export interface Place { base: Base; rel: string; full: string }

/**
 * A Library path (`home/<rel>` or `house/<rel>`) made safe: no `..`, no empty part, the link followed, and both the
 * asked path and the file it really is on a shelf this viewer may read. Null means "not in the Library".
 */
export function place(v: Viewer, libPath: string): Place | null {
  const m = /^(home|house)\/(.+)$/.exec(libPath.replace(/\/+$/, ''));
  if (!m || /[\0\n\r]/.test(m[2])) return null;
  const base = m[1] as Base;
  const rel = m[2];
  if (rel.split('/').some((p) => !p || p === '.' || p === '..')) return null;
  if (!mayRead(v, base, rel)) return null;
  const root = realBase(base);
  if (!root) return null;
  let real: string;
  try { real = fs.realpathSync(path.join(root, rel)); } catch { return null; }
  const realRel = path.relative(root, real);
  if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) return null;
  if (!mayRead(v, base, realRel)) return null;
  return { base, rel, full: real };
}

// ---------- shelves, folders and files ----------

/** Expand a shelf's patterns into the folders and files that exist. */
function expand(base: Base, pattern: string[]): string[] {
  const root = realBase(base);
  if (!root) return [];
  let found = [''];
  for (const g of pattern) {
    const re = globRe(g);
    const next: string[] = [];
    for (const dir of found) {
      if (!g.includes('*')) { if (fs.existsSync(path.join(root, dir, g))) next.push(dir ? `${dir}/${g}` : g); continue; }
      let names: string[] = [];
      try { names = fs.readdirSync(path.join(root, dir)); } catch { continue; }
      for (const n of names.sort()) if (re.test(n)) next.push(dir ? `${dir}/${n}` : n);
    }
    found = next;
  }
  return found;
}

export interface ShelfRoot { path: string; name: string; type: 'dir' | 'file'; realm?: string }
export interface ShelfView { id: string; label: string; about: string; roots: ShelfRoot[]; where: string[] }

/** The shelves this viewer may read, each with the folders and files it opens on. */
export function shelves(v: Viewer): ShelfView[] {
  const out: ShelfView[] = [];
  for (const s of SHELVES) {
    if (!v.operator && s.house) continue;
    const roots: ShelfRoot[] = [];
    for (const p of s.patterns) {
      for (const rel of expand(s.base, p)) {
        const pl = place(v, `${s.base}/${rel}`);
        if (!pl) continue;
        let st: fs.Stats;
        try { st = fs.statSync(pl.full); } catch { continue; }
        const parts = rel.split('/');
        const realm = s.id === 'plans' ? parts[1] : undefined;
        // a plan folder is named by its realm and project; a machine's by its machine
        const name = s.id === 'plans' ? (parts.length > 3 ? `${parts[1]} · ${parts[3]}` : parts[1])
          : s.id === 'machines' ? parts[2] : parts[parts.length - 1];
        roots.push({ path: `${s.base}/${rel}`, name, type: st.isDirectory() ? 'dir' : 'file', ...(realm ? { realm } : {}) });
      }
    }
    if (s.id === 'plans') roots.sort((a, b) => a.path.localeCompare(b.path));
    if (s.id === 'decisions') roots.sort((a, b) => Number(a.type === 'dir') - Number(b.type === 'dir'));
    // an empty shelf is shown as empty, with where it reads from: nothing filed is not the same as nothing there
    // (someone without the realm sees no shelf at all, not an empty one)
    if (!v.operator && !roots.length) continue;
    out.push({ id: s.id, label: s.label, about: s.about, roots, where: s.patterns.map((p) => p.join('/')) });
  }
  return out;
}

export interface Entry { name: string; path: string; type: 'dir' | 'file'; size?: number; updated: string }

/** One folder level, as Skrymir reads it: opened when asked, never the whole tree. */
export function list(v: Viewer, libPath: string): { path: string; entries: Entry[] } | { error: string; status: number } {
  const pl = place(v, libPath);
  if (!pl) return { error: 'not in the Library', status: 404 };
  let names: string[];
  try {
    if (!fs.statSync(pl.full).isDirectory()) return { error: 'not a folder', status: 400 };
    names = fs.readdirSync(pl.full);
  } catch { return { error: 'unreadable', status: 404 }; }
  const entries: Entry[] = [];
  for (const n of names) {
    if (n.startsWith('.')) continue;
    const child = `${libPath.replace(/\/+$/, '')}/${n}`;
    const cp = place(v, child);
    if (!cp) continue; // a hidden shelf, or a link that leads out of the Library
    let st: fs.Stats;
    try { st = fs.statSync(cp.full); } catch { continue; }
    entries.push({ name: n, path: child, type: st.isDirectory() ? 'dir' : 'file', ...(st.isFile() ? { size: st.size } : {}), updated: st.mtime.toISOString() });
  }
  const order = shelfOf(pl.base, pl.rel)?.order ?? 'name';
  entries.sort((a, b) => Number(b.type === 'dir') - Number(a.type === 'dir')
    || (order === 'recent' ? b.updated.localeCompare(a.updated) : a.name.localeCompare(b.name, undefined, { numeric: true })));
  return { path: libPath, entries };
}

export interface FileView { path: string; name: string; shelf: string; size: number; updated: string; body: string; note?: string }

/** One file, read-only. Over 512 KB, or not text, it is named and not sent. */
export function read(v: Viewer, libPath: string): FileView | { error: string; status: number } {
  const pl = place(v, libPath);
  if (!pl) return { error: 'not in the Library', status: 404 };
  let st: fs.Stats;
  try { st = fs.statSync(pl.full); } catch { return { error: 'unreadable', status: 404 }; }
  if (!st.isFile()) return { error: 'not a file', status: 400 };
  const head = { path: libPath, name: path.basename(pl.rel), shelf: shelfOf(pl.base, pl.rel)!.id, size: st.size, updated: st.mtime.toISOString() };
  if (st.size > MAX_BYTES) return { ...head, body: '', note: 'file too large to preview' };
  const buf = fs.readFileSync(pl.full);
  if (buf.includes(0)) return { ...head, body: '', note: 'not a text file' };
  return { ...head, body: buf.toString('utf8') };
}

// ---------- every file on the shelves (for links and search) ----------

/** A file on the shelves; `full` is where it really is, already checked by the walk, and never sent out. */
export interface Known { path: string; name: string; size: number; mtimeMs: number; full: string }
const WALK_TTL_MS = 30_000;
const MAX_FILES = 60_000;
const walked = new Map<string, { at: number; files: Known[] }>();

/** Every file this viewer may read, walked from the shelves and kept for half a minute. Links are checked one by one. */
export function allFiles(v: Viewer): Known[] {
  const key = v.operator ? '*' : [...v.realms].sort().join(',');
  const hit = walked.get(key);
  if (hit && Date.now() - hit.at < WALK_TTL_MS) return hit.files;
  const files: Known[] = [];
  const seen = new Set<string>();
  const walk = (lib: string, full: string, depth: number) => {
    if (depth > 12 || files.length >= MAX_FILES) return;
    let ents: fs.Dirent[];
    try { ents = fs.readdirSync(full, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const childLib = `${lib}/${e.name}`;
      let childFull = path.join(full, e.name);
      let isDir = e.isDirectory(), isFile = e.isFile();
      if (e.isSymbolicLink()) {
        const pl = place(v, childLib);
        if (!pl) continue;
        childFull = pl.full;
        try { const st = fs.statSync(childFull); isDir = st.isDirectory(); isFile = st.isFile(); } catch { continue; }
      }
      if (isDir) walk(childLib, childFull, depth + 1);
      else if (isFile && !seen.has(childLib)) {
        seen.add(childLib);
        try { const st = fs.statSync(childFull); files.push({ path: childLib, name: e.name, size: st.size, mtimeMs: st.mtimeMs, full: childFull }); } catch { /* gone */ }
      }
    }
  };
  for (const s of shelves(v)) {
    for (const r of s.roots) {
      const pl = place(v, r.path);
      if (!pl) continue;
      if (r.type === 'dir') walk(r.path, pl.full, 0);
      else if (!seen.has(r.path)) {
        seen.add(r.path);
        try { const st = fs.statSync(pl.full); files.push({ path: r.path, name: path.basename(r.path), size: st.size, mtimeMs: st.mtimeMs, full: pl.full }); } catch { /* gone */ }
      }
    }
  }
  walked.set(key, { at: Date.now(), files });
  return files;
}

/**
 * Where a path written in a document leads in the Library, or null. A document names files from the home's root (the
 * same path as `$YMIR_HOME/hodd/docs/x.md` without the variable), through the variable, from the runtime's root
 * (`docs/fixes/…`), relative to itself (`./002-next.md`), or shortened with a leading ellipsis (`…/ymir/plans/408-x.md`): the
 * shortened form leads somewhere only when exactly one file on the shelves ends that way.
 */
export function resolveRef(v: Viewer, ref: string, from?: string): string | null {
  let r = ref.trim().replace(/^<|>$/g, '').replace(/[#?].*$/, '').replace(/[.,;:]+$/, '');
  if (!r || /^[a-z]+:\/\//i.test(r) || r.length > 400) return null;
  r = r.replace(/^\$\{?YMIR_HOME\}?\//, '').replace(/^\$\{?YMIR_RUNTIME_DIR\}?\//, 'house:');
  // a file, or a folder on a shelf (a folder opens as its listing)
  const isFile = (lib: string) => { const pl = place(v, lib.replace(/\/+$/, '')); try { return !!pl && (fs.statSync(pl.full).isFile() || fs.statSync(pl.full).isDirectory()); } catch { return false; } };
  const short = /^(?:…|\.\.\.)\/(.+)$/.exec(r);
  if (short) {
    const tail = `/${short[1]}`;
    const hits = allFiles(v).filter((f) => f.path.endsWith(tail));
    return hits.length === 1 ? hits[0].path : null;
  }
  r = r.replace(/\/+$/, '');
  if (r.startsWith('house:')) { const lib = `house/${r.slice(6)}`; return isFile(lib) ? lib : null; }
  if (/^(home|house)\//.test(r) && isFile(r)) return r;
  if (from && (r.startsWith('./') || r.startsWith('../') || !r.includes('/'))) {
    const m = /^(home|house)\/(.+)$/.exec(from);
    if (m) {
      const rel = path.posix.normalize(path.posix.join(path.posix.dirname(m[2]), r));
      if (!rel.startsWith('..')) { const lib = `${m[1]}/${rel}`; if (isFile(lib)) return lib; }
    }
    if (!r.includes('/')) return null;
  }
  const clean = r.replace(/^\.\//, '');
  if (clean.startsWith('../')) return null;
  for (const lib of [`home/${clean}`, `house/${clean}`]) if (isFile(lib)) return lib;
  return null;
}

// ---------- search ----------

const TEXT = /\.(md|markdown|txt|ya?ml|jsonl?|decision|toon|log|csv|tsv|sh|py|ts|mjs|js|ex|exs)$/i;
const titles = new Map<string, { mtimeMs: number; title: string }>();
const SEARCH_BUDGET_MS = 4_000;

/** A page's title: its first heading, else its file name. */
function titleOf(f: Known, body: string): string {
  const hit = titles.get(f.path);
  if (hit && hit.mtimeMs === f.mtimeMs) return hit.title;
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(body);
  const h = /^#{1,3}\s+(.+?)\s*#*\s*$/m.exec(fm ? body.slice(fm[0].length) : body);
  const title = (h?.[1] ?? f.name).replace(/[*_`]/g, '').slice(0, 200);
  titles.set(f.path, { mtimeMs: f.mtimeMs, title });
  return title;
}

export interface Hit { path: string; title: string; shelf: string; updated: string; snippet: string; in: 'title' | 'path' | 'text' }

/**
 * Every word of the question, in a page's title, path or text. Titles first, then paths, then text; newest first
 * within each. Reads the files where they lie (the disk's own cache keeps this quick); never more than the budget.
 */
export function search(v: Viewer, q: string, limit = 60): { hits: Hit[]; scanned: number; total: number; partial: boolean } {
  const words = q.toLowerCase().split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 2).slice(0, 8);
  const files = allFiles(v).filter((f) => TEXT.test(f.name) && f.size <= MAX_BYTES);
  if (!words.length) return { hits: [], scanned: 0, total: files.length, partial: false };
  const started = Date.now();
  const hits: (Hit & { rank: number; t: number })[] = [];
  const res = words.map((w) => new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  let scanned = 0;
  let partial = false;
  for (const f of files) {
    if (Date.now() - started > SEARCH_BUDGET_MS) { partial = true; break; }
    scanned++;
    let body: string;
    try { body = fs.readFileSync(f.full, 'utf8'); } catch { continue; }
    const title = titleOf(f, body);
    const inTitle = res.map((r) => r.test(title));
    const inPath = res.map((r, i) => inTitle[i] || r.test(f.path));
    // the text is read only for the words the title and path did not already hold
    if (!res.every((r, i) => inPath[i] || r.test(body))) continue;
    const rank = inTitle.every(Boolean) ? 0 : inPath.every(Boolean) ? 1 : 2;
    let at = -1;
    for (const r of res) { const m = r.exec(body); if (m) { at = m.index; break; } }
    const from = Math.max(0, at - 70);
    const snippet = at < 0 ? '' : `${from > 0 ? '…' : ''}${body.slice(from, at + 130).replace(/\s+/g, ' ').trim()}${at + 130 < body.length ? '…' : ''}`;
    const [base, ...rest] = f.path.split('/');
    hits.push({ path: f.path, title, shelf: shelfOf(base as Base, rest.join('/'))?.id ?? '', updated: new Date(f.mtimeMs).toISOString(),
      snippet, in: (['title', 'path', 'text'] as const)[rank], rank, t: f.mtimeMs });
  }
  hits.sort((a, b) => a.rank - b.rank || b.t - a.t);
  return { hits: hits.slice(0, limit).map(({ rank: _r, t: _t, ...h }) => h), scanned, total: files.length, partial };
}

// ---------- a plan ----------

export interface PlanView { path: string; number: number | null; title: string; status: string | null; changelog: string | null }

/** A plan file: one on a plan shelf (a realm's or a machine's) whose name is not its ledger's README. */
export function isPlan(libPath: string): boolean {
  const m = /^(home|house)\/(.+)$/.exec(libPath);
  if (!m) return false;
  const s = shelfOf(m[1] as Base, m[2]);
  return !!s && (s.id === 'plans' || s.id === 'machines') && /\.md$/i.test(m[2]) && !/(^|\/)README\.md$/i.test(m[2]);
}

/** The status line a plan states, in any of the ways the house writes it. */
export function statusOf(body: string): string | null {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(body);
  const fs1 = fm && /^status:\s*["']?(.+?)["']?\s*$/m.exec(fm[1]);
  if (fs1) return fs1[1].slice(0, 300);
  const m = /(?:^|\s|\|)\**status\**:?\**\s*:?\s*(.+)$/im.exec(fm ? body.slice(fm[0].length) : body);
  if (!m) return null;
  return m[1].replace(/\s+\*{0,2}(priority|owner|opened)\*{0,2}:.*$/i, '').replace(/[*_]/g, '').replace(/\s*\|\s*$/, '').trim().slice(0, 300) || null;
}

/** A plan's CHANGE LOG section (its Markdown), or null when it keeps none. */
export function changelogOf(body: string): string | null {
  const lines = body.split('\n');
  const at = lines.findIndex((l) => /^#{1,6}\s*change\s*-?\s*log\b/i.test(l));
  if (at < 0) return null;
  const level = /^(#+)/.exec(lines[at])![1].length;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) { const h = /^(#+)\s/.exec(lines[i]); if (h && h[1].length <= level) { end = i; break; } }
  const text = lines.slice(at + 1, end).join('\n').trim();
  return text || null;
}

export function plan(v: Viewer, libPath: string): PlanView | { error: string; status: number } {
  if (!isPlan(libPath)) return { error: 'not a plan', status: 400 };
  const f = read(v, libPath);
  if ('error' in f) return f;
  const n = /^(\d+)[-_ .]/.exec(f.name);
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(f.body);
  const h = /^#\s+(.+)$/m.exec(fm ? f.body.slice(fm[0].length) : f.body);
  return { path: libPath, number: n ? Number(n[1]) : null, title: (h?.[1] ?? f.name).trim(), status: statusOf(f.body), changelog: changelogOf(f.body) };
}
