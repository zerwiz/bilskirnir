/**
 * Docs and artifacts (plan 452): one panel beside the chat where a person and an agent make something together.
 *
 * A doc has an identifier and a list of versions. The agent edits it by that identifier (`edit`, `append`, `replace`);
 * every change is a new version that names the changed range, so the page can show it being written and undo it.
 *
 *   kinds:  markdown | html | svg | mermaid | react | code
 *   undo:   a new version that restores the body of the head's parent (nothing is ever deleted from the history)
 *   open:   a Library path (`home/...`) is read in place and kept as a doc that remembers where it came from
 *   save:   only a doc that came from, or is filed under, the home's docs or plans is written back, through the
 *           home's own door (`bin/vault/home-sync.sh begin` then `ship`), with a CHANGE LOG line. The vault, the
 *           key shelf and the repo are out of reach here (repo docs go on a branch, RULES/59).
 */
import fs from 'node:fs';
import path from 'node:path';
import { db, now } from './db.js';
import { hub } from './lib/hub.js';
import { newId } from './lib/ids.js';
import { door, lastLine, run, ymirHome } from './lib/ymir.js';
import { place, read as readLibrary, shelfOf, type Viewer } from './library.js';

export const KINDS = ['markdown', 'html', 'svg', 'mermaid', 'react', 'code'] as const;
export type DocKind = (typeof KINDS)[number];
export const MAX_BODY = 400_000;

db.exec(`
CREATE TABLE IF NOT EXISTS docs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  lang TEXT,
  source_path TEXT,
  head INTEGER NOT NULL DEFAULT 1,
  saved INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS doc_versions (
  doc_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  parent INTEGER,
  body TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  by TEXT NOT NULL,
  from_pos INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  inserted INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  PRIMARY KEY (doc_id, n)
);
CREATE TABLE IF NOT EXISTS doc_kv (
  doc_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  k TEXT NOT NULL,
  v TEXT NOT NULL,
  PRIMARY KEY (doc_id, scope, k)
);
`);

export interface DocRow { id: string; user_id: string; kind: DocKind; title: string; lang: string | null; source_path: string | null; head: number; saved: number | null; created_at: number; updated_at: number }
export interface VersionRow { doc_id: string; n: number; parent: number | null; body: string; note: string; by: string; from_pos: number; removed: number; inserted: number; at: number }
export interface DocView { id: string; kind: DocKind; title: string; lang: string | null; sourcePath: string | null; head: number; savedAt: number | null; body: string; versions: VersionMeta[]; updatedAt: number }
export interface VersionMeta { n: number; note: string; by: string; at: number; from: number; removed: number; inserted: number }

export class DocError extends Error { constructor(message: string, readonly status = 400) { super(message); } }

const meta = (v: VersionRow): VersionMeta => ({ n: v.n, note: v.note, by: v.by, at: v.at, from: v.from_pos, removed: v.removed, inserted: v.inserted });

export function getDoc(userId: string, id: string): DocRow {
  const d = db.prepare('SELECT * FROM docs WHERE id=? AND user_id=?').get(id, userId) as DocRow | undefined;
  if (!d) throw new DocError('There is no such document.', 404);
  return d;
}

export function versionBody(id: string, n: number): string | null { return version(id, n)?.body ?? null; }

const version = (id: string, n: number) => db.prepare('SELECT * FROM doc_versions WHERE doc_id=? AND n=?').get(id, n) as VersionRow | undefined;

export function view(userId: string, id: string, withBody = true): DocView {
  const d = getDoc(userId, id);
  const head = version(id, d.head)!;
  const vs = db.prepare('SELECT * FROM doc_versions WHERE doc_id=? ORDER BY n').all(id) as VersionRow[];
  return { id: d.id, kind: d.kind, title: d.title, lang: d.lang, sourcePath: d.source_path, head: d.head, savedAt: d.saved, body: withBody ? head.body : '', versions: vs.map(meta), updatedAt: d.updated_at };
}

export function listDocs(userId: string): Omit<DocView, 'body' | 'versions'>[] {
  const rows = db.prepare('SELECT * FROM docs WHERE user_id=? ORDER BY updated_at DESC LIMIT 200').all(userId) as DocRow[];
  return rows.map((d) => ({ id: d.id, kind: d.kind, title: d.title, lang: d.lang, sourcePath: d.source_path, head: d.head, savedAt: d.saved, updatedAt: d.updated_at }));
}

export function kindOf(x: unknown): DocKind {
  const k = String(x ?? 'markdown').toLowerCase();
  if (k === 'md') return 'markdown';
  if (k === 'jsx' || k === 'tsx') return 'react';
  if (k === 'htm') return 'html';
  return (KINDS as readonly string[]).includes(k) ? (k as DocKind) : 'code';
}

const tell = (userId: string, ev: Record<string, unknown>) => hub.emit(userId, { type: 'doc', ...ev } as any);

function putVersion(d: DocRow, body: string, note: string, by: string, parent: number | null, pos: { from: number; removed: number; inserted: number }): VersionRow {
  if (body.length > MAX_BODY) throw new DocError(`A document may hold up to ${MAX_BODY} characters; this one would be ${body.length}.`, 413);
  const n = (db.prepare('SELECT MAX(n) m FROM doc_versions WHERE doc_id=?').get(d.id) as { m: number | null }).m! + 1;
  const row: VersionRow = { doc_id: d.id, n, parent, body, note: note.slice(0, 240), by, from_pos: pos.from, removed: pos.removed, inserted: pos.inserted, at: now() };
  db.prepare('INSERT INTO doc_versions(doc_id,n,parent,body,note,by,from_pos,removed,inserted,at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(row.doc_id, row.n, row.parent, row.body, row.note, row.by, row.from_pos, row.removed, row.inserted, row.at);
  db.prepare('UPDATE docs SET head=?, updated_at=? WHERE id=?').run(n, row.at, d.id);
  return row;
}

export function create(userId: string, o: { title: string; kind?: unknown; body?: string; lang?: string | null; sourcePath?: string | null; by: string; note?: string }): DocView {
  const kind = kindOf(o.kind);
  const id = newId('doc');
  const t = now();
  const title = (o.title || 'Untitled').trim().slice(0, 120) || 'Untitled';
  db.prepare('INSERT INTO docs(id,user_id,kind,title,lang,source_path,head,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, userId, kind, title, o.lang ?? null, o.sourcePath ?? null, 0, t, t);
  const d = db.prepare('SELECT * FROM docs WHERE id=?').get(id) as DocRow;
  const body = o.body ?? '';
  db.prepare('INSERT INTO doc_versions(doc_id,n,parent,body,note,by,from_pos,removed,inserted,at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(id, 1, null, body, o.note ?? 'created', o.by, 0, 0, body.length, t);
  db.prepare('UPDATE docs SET head=1 WHERE id=?').run(id);
  const v = view(userId, d.id);
  tell(userId, { action: 'created', id, kind, title, head: 1, by: o.by });
  return v;
}

/** Open a Library path as a doc (read in place, never copied away), or the doc already opened from it. */
export function openFromLibrary(userId: string, viewer: Viewer, libPath: string, by: string): DocView {
  const f = readLibrary(viewer, libPath);
  if ('error' in f) throw new DocError(f.error === 'not in the Library' ? 'That path is not in the Library, so it cannot be opened.' : f.error, f.status);
  if (f.note) throw new DocError(`That file cannot be opened here: ${f.note}.`, 413);
  const had = db.prepare('SELECT id FROM docs WHERE user_id=? AND source_path=? ORDER BY updated_at DESC LIMIT 1').get(userId, libPath) as { id: string } | undefined;
  if (had) {
    const cur = view(userId, had.id);
    // the file changed on disk since the last version: it becomes a new version, so the person sees what moved
    if (cur.body !== f.body) {
      const d = getDoc(userId, had.id);
      putVersion(d, f.body, 'reloaded from the file', by, d.head, { from: 0, removed: cur.body.length, inserted: f.body.length });
      tell(userId, { action: 'edited', id: had.id, head: d.head + 1 });
    }
    return view(userId, had.id);
  }
  const kind = /\.(md|markdown)$/i.test(f.name) ? 'markdown' : /\.html?$/i.test(f.name) ? 'html' : /\.svg$/i.test(f.name) ? 'svg' : /\.mmd$/i.test(f.name) ? 'mermaid' : /\.(jsx|tsx)$/i.test(f.name) ? 'react' : 'code';
  const doc = create(userId, { title: f.name, kind, body: f.body, sourcePath: libPath, by, note: 'opened from the Library' });
  return doc;
}

export interface EditArgs { /** the person typing: a run of keystrokes within half a minute is one version, not hundreds */ coalesce?: boolean; find?: string; replace?: string; append?: string; prepend?: string; body?: string; after?: string; note?: string }

/** One change, by identifier. Returns the new version with the range it touched. */
/** The note a person's own typing carries. */
export const HAND = 'you edited';

export function edit(userId: string, id: string, a: EditArgs, by: string): { doc: DocView; version: VersionMeta } {
  const d = getDoc(userId, id);
  const head0 = version(id, d.head)!;
  const cur = head0.body;
  let next: string; let from: number; let removed = 0; let inserted = 0; let note = a.note ?? '';
  if (typeof a.body === 'string') {
    next = a.body; from = 0; removed = cur.length; inserted = next.length;
    // the changed range is the middle that differs, so a rewrite that kept most of the page highlights only the news
    let s = 0; while (s < cur.length && s < next.length && cur[s] === next[s]) s++;
    let e = 0; while (e < cur.length - s && e < next.length - s && cur[cur.length - 1 - e] === next[next.length - 1 - e]) e++;
    from = s; removed = cur.length - s - e; inserted = next.length - s - e;
    note ||= a.coalesce ? HAND : 'rewrote the document';
  } else if (typeof a.find === 'string') {
    if (!a.find) throw new DocError('`find` is empty: name the exact text to change.');
    const first = cur.indexOf(a.find);
    if (first < 0) throw new DocError('That text is not in the document as it stands now. Read the document again, then name the text exactly.', 409);
    if (cur.indexOf(a.find, first + 1) >= 0) throw new DocError('That text is in the document more than once. Include more of the lines around it so it is named once.', 409);
    const rep = String(a.replace ?? '');
    next = cur.slice(0, first) + rep + cur.slice(first + a.find.length);
    from = first; removed = a.find.length; inserted = rep.length;
    note ||= rep ? 'changed a passage' : 'removed a passage';
  } else if (typeof a.append === 'string' || typeof a.prepend === 'string') {
    const add = String(a.append ?? a.prepend);
    if (typeof a.append === 'string') {
      const lead = a.after ? 0 : cur && !cur.endsWith('\n') ? 1 : 0;
      if (a.after) {
        const at = cur.indexOf(a.after);
        if (at < 0) throw new DocError('The anchor text `after` is not in the document.', 409);
        if (cur.indexOf(a.after, at + 1) >= 0) throw new DocError('The anchor text `after` is in the document more than once.', 409);
        const pos = at + a.after.length;
        next = cur.slice(0, pos) + add + cur.slice(pos); from = pos; inserted = add.length;
      } else { next = cur + (lead ? '\n' : '') + add; from = cur.length; inserted = add.length + lead; }
    } else { next = add + cur; from = 0; inserted = add.length; }
    note ||= 'added text';
  } else throw new DocError('Give `body`, or `find` with `replace`, or `append` or `prepend`.');
  if (next === cur) throw new DocError('That change leaves the document as it was.', 409);
  if (a.coalesce && head0.by === by && head0.note === HAND && head0.parent !== null && now() - head0.at < 30_000) {
    // the same hand, still typing: the head version is rewritten in place (its parent stays, so one undo takes the whole run back)
    const base = version(id, head0.parent)!.body;
    let s = 0; while (s < base.length && s < next.length && base[s] === next[s]) s++;
    let e = 0; while (e < base.length - s && e < next.length - s && base[base.length - 1 - e] === next[next.length - 1 - e]) e++;
    db.prepare('UPDATE doc_versions SET body=?, from_pos=?, removed=?, inserted=?, at=? WHERE doc_id=? AND n=?').run(next, s, base.length - s - e, next.length - s - e, now(), id, head0.n);
    db.prepare('UPDATE docs SET updated_at=? WHERE id=?').run(now(), id);
    tell(userId, { action: 'edited', id, head: head0.n, from: s, removed: base.length - s - e, inserted: next.length - s - e, note: HAND, by });
    return { doc: view(userId, id), version: meta(version(id, head0.n)!) };
  }
  const v = putVersion(d, next, note, by, d.head, { from, removed, inserted });
  tell(userId, { action: 'edited', id, head: v.n, from, removed, inserted, note: v.note, by });
  return { doc: view(userId, id), version: meta(v) };
}

/** Undo: a new version that restores what the head's parent said. Nothing is erased from the history. */
export function undo(userId: string, id: string, by: string, guard: { expect?: number; notAgainWithin?: number } = {}): DocView {
  const d = getDoc(userId, id);
  const head = version(id, d.head)!;
  // two hearers of one "undo that" (the panel and the agent) must not undo twice
  if (guard.expect !== undefined && guard.expect !== d.head) throw new DocError('The document changed since you asked: nothing was undone.', 409);
  if (guard.notAgainWithin && head.note.startsWith('undid') && head.by !== by && now() - head.at < guard.notAgainWithin) throw new DocError('That was already undone a moment ago.', 409);
  if (head.parent === null) throw new DocError('Nothing to undo: this is the first version.', 409);
  const target = version(id, head.parent)!;
  const v = putVersion(d, target.body, `undid v${head.n}`, by, target.parent, { from: 0, removed: head.body.length, inserted: target.body.length });
  tell(userId, { action: 'undone', id, head: v.n, from: 0, removed: head.body.length, inserted: target.body.length, note: v.note, by });
  return view(userId, id);
}

/** Restore any earlier version as a new one (the version list's "restore"). */
export function restore(userId: string, id: string, n: number, by: string): DocView {
  const d = getDoc(userId, id);
  const target = version(id, n);
  if (!target) throw new DocError('There is no such version.', 404);
  const head = version(id, d.head)!;
  if (target.body === head.body) throw new DocError('That version is the one already showing.', 409);
  const v = putVersion(d, target.body, `restored v${n}`, by, d.head, { from: 0, removed: head.body.length, inserted: target.body.length });
  tell(userId, { action: 'edited', id, head: v.n, from: 0, removed: head.body.length, inserted: target.body.length, note: v.note, by });
  return view(userId, id);
}

export function rename(userId: string, id: string, title: string): DocView {
  getDoc(userId, id);
  db.prepare('UPDATE docs SET title=? WHERE id=?').run(title.trim().slice(0, 120) || 'Untitled', id);
  tell(userId, { action: 'renamed', id });
  return view(userId, id);
}

export function remove(userId: string, id: string) {
  getDoc(userId, id);
  db.prepare('DELETE FROM doc_versions WHERE doc_id=?').run(id);
  db.prepare('DELETE FROM doc_kv WHERE doc_id=?').run(id);
  db.prepare('DELETE FROM docs WHERE id=?').run(id);
  tell(userId, { action: 'closed', id });
}

// ---------- saving into the home ----------

const slug = (s: string) => s.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'note';

/** Where a doc is written: the file it came from, or a new one under the home's docs. Only the docs and plans shelves. */
export function savePathFor(d: DocRow): string {
  if (d.source_path) return d.source_path;
  const ext = d.kind === 'markdown' ? 'md' : d.kind === 'html' ? 'html' : d.kind === 'svg' ? 'svg' : d.kind === 'mermaid' ? 'mmd' : d.kind === 'react' ? 'jsx' : 'txt';
  return `home/hodd/docs/${slug(d.title)}.${ext}`;
}

/** The CHANGE LOG line a saved Markdown file gets (RULES/06: the body shows the latest, the log keeps the history). */
export function changeLogLine(who: string, note: string, d = new Date()): string {
  return `- ${d.toISOString().slice(0, 10)} — ${who}: ${note || 'edited in Bilskirnir'}. Source: a Bilskirnir document session.`;
}

export function withChangeLog(body: string, line: string): string {
  const text = body.endsWith('\n') ? body : `${body}\n`;
  return /^## CHANGE LOG\s*$/m.test(text) ? `${text}${line}\n` : `${text}\n## CHANGE LOG\n\n${line}\n`;
}

export async function save(userId: string, viewer: Viewer, id: string, who: string): Promise<{ path: string; saved: true; line: string | null; note: string }> {
  const d = getDoc(userId, id);
  if (!viewer.operator) throw new DocError('Only the operator saves into the house.', 403);
  const libPath = savePathFor(d);
  const m = /^(home|house)\/(.+)$/.exec(libPath);
  if (!m) throw new DocError('That path is not in the Library.');
  if (m[1] === 'house') throw new DocError('A document of the repository is not saved from here: it goes on a branch and a pull request (RULES/59). Copy it into the home, or ask an agent to branch it.', 403);
  const rel = m[2];
  const parts = rel.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.'))) throw new DocError('That path cannot be saved to.', 403);
  const shelf = shelfOf('home', rel);
  if (!shelf || !['docs', 'plans', 'audits'].includes(shelf.id)) throw new DocError('Only the home\'s docs and plans can be saved from here.', 403);
  const sync = door('bin', 'vault', 'home-sync.sh');
  if (!sync) throw new DocError('The home\'s own door (bin/vault/home-sync.sh) is not on this machine, so nothing can be saved into the home.', 503);
  const head = version(id, d.head)!;
  const note = db.prepare('SELECT note FROM doc_versions WHERE doc_id=? ORDER BY n DESC LIMIT 6').all(id) as { note: string }[];
  const said = [...new Set(note.map((n) => n.note).filter((n) => n && !/^(created|opened from the Library|reloaded|saved with|undid|restored)/.test(n)))].slice(0, 2).join('; ');
  const isMd = d.kind === 'markdown' && /\.md$/i.test(rel);
  const line = isMd ? changeLogLine(who, said) : null;
  const body = isMd ? withChangeLog(head.body, line!) : head.body;
  const root = ymirHome();
  const full = path.join(root, rel);
  const under = path.relative(fs.realpathSync(root), path.resolve(fs.realpathSync(root), rel));
  if (under.startsWith('..') || path.isAbsolute(under)) throw new DocError('That path leads out of the home.', 403);
  // an existing file is read through the Library's own check, so a link cannot lead the write outside the shelf
  if (fs.existsSync(full) && !place(viewer, libPath)) throw new DocError('That file is not one the Library lets you reach.', 403);
  const begun = await run(sync, ['begin'], 60_000);
  if (begun.code !== 0) throw new DocError(`The home would not open for an edit: ${lastLine(begun.err || begun.out)}`, 502);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, body);
  const shipped = await run(sync, ['ship', `${slug(d.title)}: saved from Bilskirnir`, rel], 120_000);
  if (shipped.code !== 0) throw new DocError(`The home would not take the file: ${lastLine(shipped.err || shipped.out)}`, 502);
  const t = now();
  db.prepare('UPDATE docs SET saved=?, source_path=? WHERE id=?').run(t, libPath, id);
  if (line) {
    // the log line is part of the file now, so the doc shows it too: one more version, so what he sees is what is on disk
    putVersion(getDoc(userId, id), body, 'saved with a CHANGE LOG line', 'bilskirnir', d.head, { from: head.body.length, removed: 0, inserted: body.length - head.body.length });
    tell(userId, { action: 'saved', id, head: d.head + 1, path: libPath });
  } else tell(userId, { action: 'saved', id, head: d.head, path: libPath });
  return { path: libPath, saved: true, line, note: 'Saved into the home and committed.' };
}

// ---------- artifact storage (per doc, personal or shared) ----------

export type Scope = 'personal' | 'shared';
const MAX_KEY = 200;
const MAX_VALUE = 100_000;
const MAX_KEYS = 200;

export function kvScope(s: unknown): Scope { return s === 'shared' ? 'shared' : 'personal'; }

export function kvGet(userId: string, id: string, scope: Scope, key: string): string | null {
  getDoc(userId, id);
  const r = db.prepare('SELECT v FROM doc_kv WHERE doc_id=? AND scope=? AND k=?').get(id, scope, key) as { v: string } | undefined;
  return r ? r.v : null;
}

export function kvSet(userId: string, id: string, scope: Scope, key: string, value: string) {
  getDoc(userId, id);
  if (!key || key.length > MAX_KEY) throw new DocError('A storage key is 1 to 200 characters.');
  if (value.length > MAX_VALUE) throw new DocError(`A stored value may hold up to ${MAX_VALUE} characters.`, 413);
  const n = (db.prepare('SELECT COUNT(*) c FROM doc_kv WHERE doc_id=? AND scope=?').get(id, scope) as { c: number }).c;
  const has = kvGet(userId, id, scope, key) !== null;
  if (!has && n >= MAX_KEYS) throw new DocError(`An artifact may keep up to ${MAX_KEYS} keys.`, 413);
  db.prepare('INSERT INTO doc_kv(doc_id,scope,k,v) VALUES (?,?,?,?) ON CONFLICT(doc_id,scope,k) DO UPDATE SET v=excluded.v').run(id, scope, key, value);
}

export function kvDelete(userId: string, id: string, scope: Scope, key: string) {
  getDoc(userId, id);
  db.prepare('DELETE FROM doc_kv WHERE doc_id=? AND scope=? AND k=?').run(id, scope, key);
}

export function kvList(userId: string, id: string, scope: Scope, prefix = ''): string[] {
  getDoc(userId, id);
  return (db.prepare('SELECT k FROM doc_kv WHERE doc_id=? AND scope=? ORDER BY k').all(id, scope) as { k: string }[]).map((r) => r.k).filter((k) => k.startsWith(prefix));
}
