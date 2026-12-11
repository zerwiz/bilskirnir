import { useCallback, useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { conversationsApi, todosApi, type LibraryConversationHit, type TodoReport } from '../../lib/configApi';
import { useConfigUI } from '../../configStore';
import { libraryApi, type LibraryEntry, type LibraryFileView, type LibraryHit, type LibraryIndex, type LibraryPlan, type LibraryShelf } from '../../lib/configApi';
import { DRAWER_QUERY, useMedia } from '../../lib/media';
import { useStore, displayName } from '../../store';
import { RoomsButton } from '../Sidebar';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { LibraryTab } from '../config/LibraryTab';
import { Glyph } from '../config/glyphs';
import { formatBytes } from '../config/ui';

const HASH = '#library=';
const fromHash = () => (typeof location !== 'undefined' && location.hash.startsWith(HASH) ? decodeURIComponent(location.hash.slice(HASH.length)) || null : null);

/**
 * What is open in the Library: a house path (`home/…`, `house/…`) or a bot's own files (`bot:<id>`). The open page is
 * kept in the address (`#library=<path>`), so a page can be linked to and the browser's Back returns to the last one.
 */
export const useLibrary = create<{ open: string | null; go(path: string | null): void }>((set) => ({
  open: fromHash(),
  go: (open) => {
    if (open !== fromHash()) history.pushState(null, '', open ? `${HASH}${encodeURIComponent(open)}` : location.pathname + location.search);
    set({ open });
  },
}));
if (typeof window !== 'undefined') window.addEventListener('popstate', () => useLibrary.setState({ open: fromHash() }));

const BOT = 'bot:';
const CONV = 'conv:';

/**
 * The Library (plan 259 §15.13): the house's knowledge read in place — the plan ledgers, the docs, the workers'
 * reports, the decisions and the questions, the fix notes, runbooks and features — beside the files the bots made.
 * It reads; nothing here writes to the home.
 */
export function LibraryView() {
  const open = useLibrary((s) => s.open);
  const go = useLibrary((s) => s.go);
  const narrow = useMedia(DRAWER_QUERY);
  const [index, setIndex] = useState<LibraryIndex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try { setIndex(await libraryApi.index()); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  // the start page opens first, on a wide screen; on a phone the shelves come first
  useEffect(() => { if (index?.start && !useLibrary.getState().open && !narrow) go(index.start); }, [index, narrow, go]);

  const showShelves = !narrow || !open;
  const showReader = !narrow || !!open;

  return (
    <main className="chat tasks-view library">
      <header className="tasks-view__header">
        <RoomsButton />
        <h1 className="tasks-view__title library__title">Library</h1>
        <button type="button" className="link-btn link-btn--small library__btn" onClick={load}>Read the shelves again</button>
      </header>
      <div className="library__body">
        {showShelves && (
          <nav className="library__shelves" aria-label="The shelves">
            <Search shelves={index?.shelves ?? []} query={query} setQuery={setQuery} open={open} />
            {!query.trim() && <>
            {error && <p className="library__state library__state--down" role="alert">The Library could not be read: {error}</p>}
            {!index && !error && <p className="library__state">Reading the shelves…</p>}
            {index && <p className="library__who">{index.operator
              ? 'You read every shelf, as the operator.'
              : index.realms && index.realms.length
                ? `You read the plans of ${index.realms.join(', ')}: the places Gimlé’s access list gives you.`
                : 'Gimlé’s access list gives you no place, so no shelf of the house is open to you.'}</p>}
            {index?.start && (
              <button type="button" className={`library__row library__row--start${open === index.start ? ' is-open' : ''}`} onClick={() => go(index.start)} aria-current={open === index.start || undefined}>
                <Glyph name="spark" size={16} /> <span>Start here: what we found</span>
              </button>
            )}
            {index?.shelves.map((s) => <Shelf key={s.id} shelf={s} open={open} />)}
            <BotsShelf open={open} />
            </>}
          </nav>
        )}
        {showReader && (
          <section className="library__reader" aria-label="The page">
            {narrow && <button type="button" className="link-btn library__btn library__back" onClick={() => go(null)}>
              <Glyph name="arrow_left" size={14} /> Back to the shelves
            </button>}
            {open?.startsWith(BOT) ? <BotFiles id={open.slice(BOT.length)} /> : open?.startsWith(CONV) ? <ConversationPage path={open} /> : open ? <Reader path={open} /> : (
              <p className="library__state">Pick a shelf on the left to read from it.</p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

/** Search the titles, paths and text of every page on the shelves; the results stand in for the shelves. */
function Search({ shelves, query, setQuery, open }: { shelves: LibraryShelf[]; query: string; setQuery: (q: string) => void; open: string | null }) {
  const go = useLibrary((s) => s.go);
  const [result, setResult] = useState<{ q: string; hits: LibraryHit[]; scanned: number; total: number; partial: boolean; conversations: LibraryConversationHit[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResult(null); setError(null); return; }
    let live = true;
    const t = setTimeout(() => {
      libraryApi.search(q).then((r) => { if (live) { setResult({ q, ...r }); setError(null); } }, (e) => live && setError((e as Error).message));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [query]);
  const label = (id: string) => shelves.find((s) => s.id === id)?.label ?? id;
  const words = query.trim().toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
  const q = query.trim();
  return (
    <div className="library__search">
      <form role="search" onSubmit={(e) => e.preventDefault()}>
        <label className="library__search-label" htmlFor="library-search">Search the Library</label>
        <div className="library__search-row">
          <input id="library-search" className="library__search-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Words in a title or a page" autoComplete="off" spellCheck={false} />
          {query && <button type="button" className="link-btn library__btn" onClick={() => setQuery('')}>Clear the search</button>}
        </div>
      </form>
      {q.length === 1 && <p className="library__state">Type at least two letters.</p>}
      {q.length >= 2 && error && <p className="library__state library__state--down" role="alert">The search failed: {error}</p>}
      {q.length >= 2 && !error && (!result || result.q !== q) && <p className="library__state" aria-live="polite">Searching…</p>}
      {result && result.q === q && (
        <div aria-live="polite">
          <p className="library__state">
            {result.hits.length === 0 ? `No page holds ${words.length > 1 ? 'all of those words' : 'that word'}${result.conversations.length ? ', but a conversation does' : ''}.`
              : `${result.hits.length === 60 ? 'The first 60' : result.hits.length === 1 ? 'One page' : `${result.hits.length} pages`}, titles first, newest first.`}
            {result.partial && ` The search stopped after ${result.scanned} of ${result.total} files; narrow it to search the rest.`}
          </p>
          <ul className="library__hits">
            {result.hits.map((h) => (
              <li key={h.path}>
                <button type="button" className={`library__hit${open === h.path ? ' is-open' : ''}`} onClick={() => go(h.path)} aria-current={open === h.path || undefined}>
                  <span className="library__hit-title"><Marked text={h.title} words={words} /></span>
                  <span className="library__hit-where">{label(h.shelf)} · <code>{h.path.replace(/^(home|house)\//, '')}</code></span>
                  {h.snippet && h.in === 'text' && <span className="library__hit-snippet"><Marked text={h.snippet} words={words} /></span>}
                </button>
              </li>
            ))}
          </ul>
          {result.conversations.length > 0 && (
            <>
              <h3 className="library__hits-head">In past conversations</h3>
              <ul className="library__hits">
                {result.conversations.map((h) => (
                  <li key={h.path}>
                    <button type="button" className={`library__hit${open === h.path ? ' is-open' : ''}`} onClick={() => go(h.path)} aria-current={open === h.path || undefined}>
                      <span className="library__hit-title">{h.agent}, {h.current ? 'the conversation open now' : `the conversation of ${new Date(h.at).toLocaleDateString()}`}</span>
                      <span className="library__hit-where">{h.role === 'user' ? 'you said' : `${h.agent} said`}</span>
                      <span className="library__hit-snippet"><Marked text={h.snippet} words={words} /></span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** One past conversation, read-only, as rank 7 keeps it: the words said, with a way to keep it as a file. */
function ConversationPage({ path }: { path: string }) {
  const m = /^conv:([^/]+)\/(\d+)$/.exec(path);
  const botId = m?.[1] ?? '';
  const generation = Number(m?.[2] ?? NaN);
  const bot = useStore((s) => s.bots.find((b) => b.id === botId));
  const [rows, setRows] = useState<import('@shared/types').Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setRows(null); setError(null);
    if (!m) { setError('not a conversation'); return; }
    conversationsApi.read(botId, generation).then((r) => live && setRows(r.rows), (e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <p className="library__state library__state--down" role="alert">This conversation could not be read: {error}</p>;
  if (!rows) return <p className="library__state">Reading the conversation…</p>;
  const said = rows.flatMap((r) => (r.kind === 'message' && r.body.type === 'message' && r.body.text.trim() ? [{ seq: r.seq, role: r.body.role, text: r.body.text, at: r.createdAt }] : []));
  const steps = rows.length - said.length;
  const name = bot ? displayName(bot) : 'The agent';
  return (
    <article className="library__page">
      <header className="library__page-head">
        <h2 className="library__page-title">{name}, {rows.length ? new Date(rows[0].createdAt).toLocaleString() : 'a conversation'}</h2>
        <p className="library__meta">{said.length === 1 ? 'one message' : `${said.length} messages`}{steps ? ` · ${steps} steps and cards not shown here` : ''} · read-only</p>
        <a className="library__plan-pr" href={conversationsApi.exportUrl(botId, generation)} download>Keep this conversation as a file</a>
      </header>
      <ol className="library__conv">
        {said.map((x) => (
          <li key={x.seq} className={`library__said library__said--${x.role}`}>
            <span className="library__said-who">{x.role === 'user' ? 'You' : name} · {new Date(x.at).toLocaleTimeString()}</span>
            <div className="library__prose"><div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{x.text}</ReactMarkdown></div></div>
          </li>
        ))}
      </ol>
    </article>
  );
}

/** Text with the searched words marked. */
function Marked({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>;
}

function Shelf({ shelf, open }: { shelf: LibraryShelf; open: string | null }) {
  const [expanded, setExpanded] = useState(() => !!open && shelf.roots.some((r) => open.startsWith(r.path)));
  const id = `shelf-${shelf.id}`;
  return (
    <div className="library__shelf">
      <button type="button" className="library__row library__shelf-head" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
        <span className={`library__caret${expanded ? ' is-down' : ''}`} aria-hidden>›</span>
        <span className="library__shelf-name">{shelf.label}</span>
        {shelf.roots.length === 0 && <span className="library__count library__count--unset">empty</span>}
        {shelf.roots.length > 1 && <span className="library__count" aria-label={`${shelf.roots.length} folders`}>{shelf.roots.length}</span>}
      </button>
      {expanded && (
        <div id={id} className="library__tree">
          <p className="library__about">{shelf.about}</p>
          {shelf.roots.length === 0 && (
            <p className="library__state library__state--unset">Nothing is filed here yet. It reads from <code>{shelf.where.join(', ')}</code> in the home.</p>
          )}
          {shelf.roots.map((r) => r.type === 'dir'
            ? <Folder key={r.path} path={r.path} name={r.name} open={open} depth={0} />
            : <FileRow key={r.path} path={r.path} name={r.name} open={open} depth={0} />)}
        </div>
      )}
    </div>
  );
}

function Folder({ path, name, open, depth }: { path: string; name: string; open: string | null; depth: number }) {
  const [expanded, setExpanded] = useState(() => !!open && open.startsWith(`${path}/`));
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!expanded || entries) return;
    libraryApi.list(path).then((r) => setEntries(r.entries), (e) => setError((e as Error).message));
  }, [expanded, entries, path]);
  return (
    <div>
      <button type="button" className="library__row" style={{ paddingInlineStart: `calc(var(--library-indent) * ${depth + 1})` }} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span className={`library__caret${expanded ? ' is-down' : ''}`} aria-hidden>›</span>
        <Glyph name="folder" size={15} opacity={0.7} />
        <span className="library__name">{name}</span>
      </button>
      {expanded && (
        <div>
          {error && <p className="library__state library__state--down">This folder could not be read: {error}</p>}
          {!entries && !error && <p className="library__state">Opening…</p>}
          {entries?.length === 0 && <p className="library__state">This folder is empty.</p>}
          {entries?.map((e) => e.type === 'dir'
            ? <Folder key={e.path} path={e.path} name={e.name} open={open} depth={depth + 1} />
            : <FileRow key={e.path} path={e.path} name={e.name} open={open} depth={depth + 1} />)}
        </div>
      )}
    </div>
  );
}

function FileRow({ path, name, open, depth }: { path: string; name: string; open: string | null; depth: number }) {
  const go = useLibrary((s) => s.go);
  const on = open === path;
  return (
    <button type="button" className={`library__row${on ? ' is-open' : ''}`} style={{ paddingInlineStart: `calc(var(--library-indent) * ${depth + 1} + var(--library-caret))` }}
      onClick={() => go(path)} aria-current={on || undefined}>
      <Glyph name="doc" size={15} opacity={0.7} />
      <span className="library__name">{name}</span>
    </button>
  );
}

/** Today's bot Library, kept as its own shelf. */
function BotsShelf({ open }: { open: string | null }) {
  const bots = useStore((s) => s.bots);
  const go = useLibrary((s) => s.go);
  const [expanded, setExpanded] = useState(() => !!open?.startsWith(BOT));
  return (
    <div className="library__shelf">
      <button type="button" className="library__row library__shelf-head" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span className={`library__caret${expanded ? ' is-down' : ''}`} aria-hidden>›</span>
        <span className="library__shelf-name">Files the bots made</span>
        {bots.length > 1 && <span className="library__count" aria-label={`${bots.length} bots`}>{bots.length}</span>}
      </button>
      {expanded && (
        <div className="library__tree">
          <p className="library__about">what each bot saved on its own computer</p>
          {bots.length === 0 && <p className="library__state">No bot is seated yet.</p>}
          {bots.map((b) => (
            <button key={b.id} type="button" className={`library__row${open === BOT + b.id ? ' is-open' : ''}`} style={{ paddingInlineStart: 'calc(var(--library-indent) + var(--library-caret))' }}
              onClick={() => go(BOT + b.id)} aria-current={open === BOT + b.id || undefined}>
              <Glyph name="folder" size={15} opacity={0.7} />
              <span className="library__name">{displayName(b)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BotFiles({ id }: { id: string }) {
  const bot = useStore((s) => s.bots.find((b) => b.id === id));
  if (!bot) return <p className="library__state">That bot is no longer seated.</p>;
  return (
    <div className="library__page">
      <h2 className="library__page-title">Files {displayName(bot)} made</h2>
      <LibraryTab bot={bot} />
    </div>
  );
}

const kindOf = (name: string) => /\.(md|markdown)$/i.test(name) ? 'markdown' : /\.json$/i.test(name) ? 'json' : 'text';

function Reader({ path }: { path: string }) {
  const [file, setFile] = useState<LibraryFileView | null>(null);
  const [folder, setFolder] = useState<LibraryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setFile(null); setFolder(null); setError(null);
    libraryApi.file(path).then((f) => live && setFile(f), (e) => {
      if (!live) return;
      if ((e as Error).message === 'not a file') libraryApi.list(path).then((l) => live && setFolder(l.entries), (e2) => live && setError((e2 as Error).message));
      else setError((e as Error).message);
    });
    return () => { live = false; };
  }, [path]);
  if (folder) return <FolderPage path={path} entries={folder} />;
  if (error) return <p className="library__state library__state--down" role="alert">This page could not be read: {error}</p>;
  if (!file) return <p className="library__state">Reading…</p>;
  return (
    <article className="library__page">
      <header className="library__page-head">
        <h2 className="library__page-title">{file.name}</h2>
        <p className="library__meta"><code>{file.path}</code> · {formatBytes(file.size)} · changed {new Date(file.updated).toLocaleString()}</p>
      </header>
      {isPlanFile(file) && <PlanPanel path={file.path} />}
      {file.shelf === 'todo' && kindOf(file.name) === 'markdown' && !file.note && <TodoCount body={file.body} />}
      {file.note ? <p className="library__state">{file.note === 'file too large to preview' ? 'This file is over 512 KB, so it is not shown here.' : 'This is not a text file, so it is not shown here.'}</p>
        : kindOf(file.name) === 'markdown' ? <Prose body={file.body} from={file.path} />
        : <Numbered text={kindOf(file.name) === 'json' ? pretty(file.body) : file.body} />}
    </article>
  );
}

/** A document's front matter (the `---` block a house document opens with), as a short list of facts. */
export function splitFront(body: string): { facts: [string, string][]; text: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(body);
  if (!m) return { facts: [], text: body };
  const facts: [string, string][] = [];
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (kv) facts.push([kv[1].replace(/_/g, ' '), kv[2].replace(/^["']|["']$/g, '')]);
  }
  return { facts, text: body.slice(m[0].length) };
}

/** The paths a page names: inline code that looks like a file, and links that are not web addresses. */
export function refsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/`([^`\n]{3,300})`/g)) if (/[\w…]\/[\w.*-]|\.(md|ya?ml|jsonl?|txt|decision)$/i.test(m[1]) && !/\s/.test(m[1].trim())) out.add(m[1].trim());
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) if (!/^[a-z]+:|^#/i.test(m[1])) out.add(m[1]);
  return [...out];
}

function Prose({ body, from }: { body: string; from: string }) {
  const { facts, text } = useMemo(() => splitFront(body), [body]);
  const go = useLibrary((s) => s.go);
  const [found, setFound] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    setFound({});
    const refs = refsIn(text);
    if (refs.length) libraryApi.resolve(refs, from).then((r) => live && setFound(r.found), () => { /* paths stay as text */ });
    return () => { live = false; };
  }, [text, from]);
  const components = useMemo<Components>(() => {
    const inLibrary = (target: string, children: React.ReactNode, title?: string) => (
      <a href={`${HASH}${encodeURIComponent(target)}`} className="library__ref" title={title ?? `Open ${target} in the Library`}
        onClick={(e) => { e.preventDefault(); go(target); }}>{children}</a>
    );
    return {
      a: ({ node: _n, href, children, ...props }) => {
        const target = href ? found[href] : undefined;
        return target ? inLibrary(target, children) : <a {...props} href={href} target="_blank" rel="noreferrer noopener">{children}</a>;
      },
      code: ({ node: _n, className, children, ...props }) => {
        const t = String(children ?? '').trim();
        const target = !className && !t.includes('\n') ? found[t] : undefined;
        if (target) return inLibrary(target, <code>{children}</code>);
        // a pull request named as owner/repo#n opens on GitHub
        const pr = !className ? /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(t) : null;
        if (pr) return <a href={`https://github.com/${pr[1]}/${pr[2]}/pull/${pr[3]}`} target="_blank" rel="noreferrer noopener" title={`Open ${t} on GitHub`}><code>{children}</code></a>;
        return <code className={className} {...props}>{children}</code>;
      },
      table: ({ node: _n, ...props }) => <div className="md-table"><table {...props} /></div>,
    };
  }, [found, go]);
  return (
    <>
      {facts.length > 0 && (
        <dl className="library__facts">
          {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      )}
      <div className="library__prose"><div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{text}</ReactMarkdown></div></div>
    </>
  );
}

function FolderPage({ path, entries }: { path: string; entries: LibraryEntry[] }) {
  const go = useLibrary((s) => s.go);
  return (
    <article className="library__page">
      <header className="library__page-head">
        <h2 className="library__page-title">{path.split('/').pop()}</h2>
        <p className="library__meta"><code>{path}</code> · {entries.length === 1 ? 'one entry' : `${entries.length} entries`}</p>
      </header>
      {entries.length === 0 ? <p className="library__state">This folder is empty.</p> : (
        <ul className="library__listing">
          {entries.map((e) => (
            <li key={e.path}>
              <button type="button" className="library__row" onClick={() => go(e.path)}>
                <Glyph name={e.type === 'dir' ? 'folder' : 'doc'} size={15} opacity={0.7} />
                <span className="library__name">{e.name}</span>
                <span className="library__when">{new Date(e.updated).toLocaleDateString()}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

const isPlanFile = (f: LibraryFileView) => (f.shelf === 'plans' || f.shelf === 'machines') && /\.md$/i.test(f.name) && !/^README\.md$/i.test(f.name);

/** The last few entries of a change log: the house appends, so the newest are at the end. */
export function latestEntries(log: string, n = 3): string[] {
  const items: string[] = [];
  for (const line of log.split('\n')) {
    if (/^[-*]\s+/.test(line)) items.push(line.replace(/^[-*]\s+/, ''));
    else if (items.length && /^\s+\S/.test(line)) items[items.length - 1] += ` ${line.trim()}`;
  }
  return items.slice(-n).reverse();
}

/** A plan's own facts: its status line, the newest of its change log, and the threads and pull requests that name it. */
function PlanPanel({ path }: { path: string }) {
  const [p, setP] = useState<LibraryPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setP(null); setError(null);
    libraryApi.plan(path).then((r) => live && setP(r), (e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [path]);
  if (error) return <p className="library__state library__state--down">This plan’s facts could not be read: {error}</p>;
  if (!p) return <p className="library__state">Reading the plan’s status…</p>;
  const jump = () => {
    const h = [...document.querySelectorAll('.library__prose h1, .library__prose h2, .library__prose h3')].find((e) => /change\s*-?\s*log/i.test(e.textContent ?? ''));
    h?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const latest = p.changelog ? latestEntries(p.changelog) : [];
  return (
    <section className="library__plan" aria-label={p.number !== null ? `Plan ${p.number} at a glance` : 'The plan at a glance'}>
      <div className="library__plan-cell">
        <h3 className="library__plan-head">Status</h3>
        {p.status ? <p className="library__plan-status">{p.status}</p> : <p className="library__state library__state--unset">This plan states no status line.</p>}
      </div>
      <div className="library__plan-cell">
        <h3 className="library__plan-head">Latest in the change log</h3>
        {latest.length === 0 ? <p className="library__state library__state--unset">This plan keeps no change log.</p> : (
          <>
            <ul className="library__plan-log">{latest.map((e, i) => <li key={i}>{e.replace(/\*\*/g, '')}</li>)}</ul>
            <button type="button" className="link-btn library__btn" onClick={jump}>Read the whole change log</button>
          </>
        )}
      </div>
      <div className="library__plan-cell library__plan-cell--wide">
        <h3 className="library__plan-head">Threads and pull requests{p.number !== null ? ` that name plan ${p.number}` : ''}</h3>
        {p.plane.state === 'not-set' && <p className="library__state library__state--unset">The plane is not running yet, so the threads and pull requests that name this plan cannot be shown.</p>}
        {p.plane.state === 'down' && <p className="library__state library__state--down" role="status">Not shown: {p.plane.why}.</p>}
        {p.plane.state === 'live' && p.number === null && <p className="library__state library__state--unset">This plan has no number, so no thread can name it.</p>}
        {p.plane.state === 'live' && p.number !== null && p.plane.threads.length === 0 && <p className="library__state">No thread names plan {p.number} yet.</p>}
        {p.plane.threads.length > 0 && (
          <ul className="library__plan-threads">
            {p.plane.threads.map((t) => (
              <li key={t.id}>
                <span className="library__plan-thread">{t.title}</span>
                <span className={`library__chip library__chip--${t.state}`}>{t.state}</span>
                {t.purpose && <span className="library__plan-purpose">{t.purpose}</span>}
                {t.pr && <a className="library__plan-pr" href={t.pr.url} target="_blank" rel="noreferrer noopener">Open pull request #{t.pr.number} on GitHub · {t.pr.state}{t.pr.checks ? ` · checks ${t.pr.checks}` : ''}</a>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** How many items a to-do list holds open and done, counted from its own check boxes. */
export function countTodo(body: string): { open: number; done: number } {
  return { open: (body.match(/^\s*[-*] \[ \]/gm) ?? []).length, done: (body.match(/^\s*[-*] \[[xX]\]/gm) ?? []).length };
}

/**
 * The file's own count, and where the live list is: rank 6 of plan 396 reads the board first (`/api/todos`), and the
 * file is the record the board was made from. The page says which one answers, never passing the record off as live.
 */
function TodoCount({ body }: { body: string }) {
  const { open, done } = useMemo(() => countTodo(body), [body]);
  const [live, setLive] = useState<TodoReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { todosApi.get().then(setLive, (e) => setError((e as Error).message)); }, []);
  const toErrands = () => useConfigUI.getState().setView('tasks');
  return (
    <div className="library__todo" role="status">
      <p>This file holds {open === 1 ? 'one item' : `${open} items`} open and {done} done, counted from its check boxes.</p>
      {error && <p className="library__state--down">The live list could not be asked: {error}</p>}
      {!live && !error && <p>Asking where the live list is…</p>}
      {live?.source === 'board' && (
        <p>The live list is the board: {live.todos.length === 1 ? 'one card' : `${live.todos.length} cards`} open now.{' '}
          <button type="button" className="link-btn library__btn library__todo-btn" onClick={toErrands}>Open the board’s list beside the errands</button></p>
      )}
      {live?.source === 'file' && <p>No board answers{live.reason ? ` (${live.reason})` : ''}, so this file is the list.</p>}
      {live?.status === 'silent' && <p className="library__state--unset">Neither the board nor the file answers{live.reason ? `: ${live.reason}` : ''}.</p>}
    </div>
  );
}

function pretty(body: string): string {
  try { return JSON.stringify(JSON.parse(body), null, 2); } catch { return body; }
}

/** Text with line numbers that are not part of a selection, as Skrymir shows it. */
function Numbered({ text }: { text: string }) {
  const lines = useMemo(() => text.replace(/\t/g, '    ').split('\n'), [text]);
  return (
    <div className="library__code" role="region" aria-label="The file, line by line" tabIndex={0}>
      {lines.map((l, i) => (
        <div key={i} className="library__line"><span className="library__ln" aria-hidden>{i + 1}</span><span>{l || ' '}</span></div>
      ))}
    </div>
  );
}
