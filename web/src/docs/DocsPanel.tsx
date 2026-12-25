import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { libraryApi, type LibraryEntry, type LibraryShelf } from '../lib/configApi';
import { docsApi, type DocKind, type DocView } from '../lib/docsApi';
import { shownBody, useDocs } from './docsStore';
import { ArtifactFrame } from './ArtifactFrame';
import { Editor } from './Editor';

const KIND_NAME: Record<DocKind, string> = { markdown: 'Document', html: 'Page', svg: 'Drawing', mermaid: 'Diagram', react: 'App', code: 'Code' };

/** Pick a file of the house to open: the shelves first, then each folder, one level at a time. */
function Picker({ onPick, onClose }: { onPick: (path: string) => void; onClose: () => void }) {
  const [shelves, setShelves] = useState<LibraryShelf[]>([]);
  const [trail, setTrail] = useState<string[]>([]);
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { libraryApi.index().then((i) => setShelves(i.shelves)).catch((e) => setErr(e.message)); }, []);
  const here = trail[trail.length - 1] ?? null;
  useEffect(() => {
    if (!here) { setEntries(null); return; }
    libraryApi.list(here).then((r) => { setEntries(r.entries); setErr(null); }).catch((e) => setErr(e.message));
  }, [here]);
  const go = (p: string) => setTrail((t) => [...t, p]);
  return (
    <div className="docs-picker" role="dialog" aria-label="Open a file of the house">
      <div className="docs-picker__head">
        <strong>{here ? here.split('/').slice(-2).join('/') : 'Open from the house'}</strong>
        <span>
          {trail.length > 0 && <button type="button" className="docs-btn" onClick={() => setTrail((t) => t.slice(0, -1))}>Back</button>}
          <button type="button" className="docs-btn" onClick={onClose}>Close</button>
        </span>
      </div>
      {err && <p className="docs-error" role="alert">{err}</p>}
      <ul className="docs-picker__list">
        {!here && shelves.flatMap((s) => s.roots.map((r) => (
          <li key={r.path}><button type="button" className="docs-picker__row" onClick={() => (r.type === 'dir' ? go(r.path) : onPick(r.path))}>
            <span>{s.label}{r.name && r.name !== s.label ? ` · ${r.name}` : ''}</span><em>{r.type === 'dir' ? 'folder' : 'file'}</em></button></li>
        )))}
        {here && entries?.map((e) => (
          <li key={e.path}><button type="button" className="docs-picker__row" onClick={() => (e.type === 'dir' ? go(e.path) : onPick(e.path))}>
            <span>{e.name}</span><em>{e.type === 'dir' ? 'folder' : 'file'}</em></button></li>
        ))}
        {here && entries?.length === 0 && <li className="docs-empty">Nothing here.</li>}
      </ul>
    </div>
  );
}

function NewDoc({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<DocKind>('markdown');
  const create = useDocs((s) => s.create);
  return (
    <form className="docs-new" onSubmit={(e) => { e.preventDefault(); void create(title.trim() || 'Untitled', kind, kind === 'markdown' ? `# ${title.trim() || 'Untitled'}\n\n` : '').then(onClose); }}>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name it" aria-label="Name of the new document" autoFocus />
      <select value={kind} onChange={(e) => setKind(e.target.value as DocKind)} aria-label="Kind">
        {(Object.keys(KIND_NAME) as DocKind[]).map((k) => <option key={k} value={k}>{KIND_NAME[k]}</option>)}
      </select>
      <button type="submit" className="docs-btn docs-btn--primary">Create it</button>
      <button type="button" className="docs-btn" onClick={onClose}>Cancel</button>
    </form>
  );
}

/** The Docs and Artifacts panel (plan 452): beside the chat on a wide screen, a whole screen on a phone. */
export function DocsPanel() {
  const { docs, current, cache, mark, reveal, said, error } = useDocs();
  const { select, undo, save, closeDoc, type, setOpen } = useDocs.getState();
  const doc: DocView | undefined = current ? cache[current] : undefined;
  const [pick, setPick] = useState(false);
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<'both' | 'source' | 'preview'>('both');
  const [old, setOld] = useState<{ n: number; body: string } | null>(null);
  const lit = mark && current && mark.id === current && Date.now() - mark.at < 8000 ? mark : null;
  // the lit range fades after a few seconds
  const [, tick] = useState(0);
  useEffect(() => { if (!mark) return; const t = setTimeout(() => tick((n) => n + 1), 8100); return () => clearTimeout(t); }, [mark]);
  useEffect(() => { setOld(null); }, [current, doc?.head]);

  const body = useMemo(() => (doc ? (old ? old.body : shownBody(doc.body, doc.id, reveal)) : ''), [doc, old, reveal]);
  const isText = doc?.kind === 'markdown' || doc?.kind === 'code';
  const writing = !!reveal && reveal.id === current;

  return (
    <aside className="docs" aria-label="Documents and artifacts">
      <header className="docs__head">
        <strong className="docs__title">Docs</strong>
        <span className="docs__actions">
          <button type="button" className="docs-btn" onClick={() => { setPick(true); setAdding(false); }}>Open a file</button>
          <button type="button" className="docs-btn" onClick={() => { setAdding(true); setPick(false); }}>New</button>
          <button type="button" className="docs-btn docs__close" onClick={() => setOpen(false)} aria-label="Close the Docs panel">Close</button>
        </span>
      </header>
      {pick && <Picker onClose={() => setPick(false)} onPick={(p) => { setPick(false); void useDocs.getState().openPath(p); }} />}
      {adding && <NewDoc onClose={() => setAdding(false)} />}
      {docs.length > 0 && (
        <nav className="docs__tabs" aria-label="Open documents">
          {docs.map((d) => (
            <span key={d.id} className={`docs__tab${d.id === current ? ' is-on' : ''}`}>
              <button type="button" onClick={() => void select(d.id)} title={d.sourcePath ?? d.title}>{d.title}</button>
              {d.id === current && <button type="button" className="docs__x" onClick={() => void closeDoc(d.id)} aria-label={`Close ${d.title}`}>×</button>}
            </span>
          ))}
        </nav>
      )}
      {error && <p className="docs-error" role="alert">{error}</p>}
      {!doc ? (
        <div className="docs-empty">
          <p>Nothing open yet.</p>
          <p>Ask your agent to open a runbook or write a new document, or open a file of the house here. You watch every change as it is written, and “undo that” takes it back.</p>
        </div>
      ) : (
        <>
          <div className="docs__bar">
            <span className="docs__kind">{KIND_NAME[doc.kind]}</span>
            <span className="docs__ver">
              <label>Version{' '}
                <select value={old?.n ?? doc.head} onChange={async (e) => { const n = Number(e.target.value); setOld(n === doc.head ? null : await docsApi.version(doc.id, n)); }} aria-label="Version">
                  {[...doc.versions].reverse().map((v) => <option key={v.n} value={v.n}>{`v${v.n}${v.n === doc.head ? ' (now)' : ''} · ${v.by}${v.note ? ` · ${v.note}` : ''}`}</option>)}
                </select>
              </label>
            </span>
            {doc.kind === 'markdown' && (
              <span className="docs__modes" role="group" aria-label="View">
                {(['both', 'source', 'preview'] as const).map((m) => <button key={m} type="button" className={`docs-btn${view === m ? ' is-on' : ''}`} aria-pressed={view === m} onClick={() => setView(m)}>{m === 'both' ? 'Both' : m === 'source' ? 'Edit' : 'Read'}</button>)}
              </span>
            )}
            {old && <button type="button" className="docs-btn docs-btn--primary" onClick={async () => { const r = await docsApi.restore(doc.id, old.n); useDocs.setState((s) => ({ cache: { ...s.cache, [doc.id]: r } })); setOld(null); }}>Restore this version</button>}
          </div>
          <div className={`docs__body docs__body--${doc.kind === 'markdown' ? view : 'one'}`}>
            {doc.kind === 'markdown' && view !== 'preview' && <Editor text={body} mark={lit} readOnly={writing || !!old} onChange={(t) => type(doc.id, t)} label={`Source of ${doc.title}`} />}
            {doc.kind === 'markdown' && view !== 'source' && <div className="docs__preview"><ReactMarkdown remarkPlugins={[remarkGfm]}>{body}</ReactMarkdown></div>}
            {doc.kind === 'code' && <Editor text={body} mark={lit} readOnly={writing || !!old} onChange={(t) => type(doc.id, t)} label={`Source of ${doc.title}`} />}
            {!isText && <ArtifactFrame id={doc.id} version={old?.n ?? doc.head} title={doc.title} />}
            {!isText && (
              <details className="docs__source">
                <summary>Source</summary>
                <Editor text={body} mark={lit} readOnly={writing || !!old} onChange={(t) => type(doc.id, t)} label={`Source of ${doc.title}`} />
              </details>
            )}
          </div>
          <footer className="docs__foot">
            <span className="docs__said" role="status" aria-live="polite">{said ?? (doc.sourcePath ? `From ${doc.sourcePath}${doc.savedAt ? ' · saved' : ''}` : 'Only here until you save it.')}</span>
            <span className="docs__actions">
              <button type="button" className="docs-btn" onClick={() => void undo()} disabled={doc.head <= 1 || writing}>Undo that</button>
              <button type="button" className="docs-btn docs-btn--primary" onClick={() => void save()} disabled={writing || !!old}>Save to the house</button>
            </span>
          </footer>
        </>
      )}
    </aside>
  );
}
