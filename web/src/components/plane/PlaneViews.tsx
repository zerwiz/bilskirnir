import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import {
  planeApi, type PlaneEvent, type PlaneNeed, type PlaneRoom, type PlaneRoomDetail, type PlaneState, type PlaneThread,
  type PlaneThreadDetail, type PlaneThreadVerb,
} from '../../lib/configApi';
import { useMedia } from '../../lib/media';
import { RoomsButton } from '../Sidebar';
import { Island } from '../config/Island';
import { Icon } from '../Icon';
import { Markdown } from '../Markdown';
import { groupThreads } from './group';

const POLL_MS = 30_000;
const LIVE_MS = 3_000;
/** Below this width a page shows one pane at a time: the list, or what was opened from it. */
const ONE_PANE = '(max-width: 1180px)';

/** Whether the plane answers, asked every half minute while the hall is open. */
export const usePlane = create<{ state: PlaneState | null; why: string | null; check(): Promise<void> }>((set) => ({
  state: null,
  why: null,
  check: async () => {
    try { const r = await planeApi.status(); set({ state: r.state, why: r.why ?? null }); }
    catch (e) { set({ state: 'down', why: (e as Error).message }); }
  },
}));

/** The sidebar's Rooms and Threads (plan 259 §15.10): never empty, and saying so until the plane runs. */
export function PlaneIslands() {
  const state = usePlane((s) => s.state);
  useEffect(() => {
    const st = usePlane.getState();
    st.check();
    const t = setInterval(() => usePlane.getState().check(), POLL_MS);
    return () => clearInterval(t);
  }, []);
  const note = state === 'not-set' ? 'The plane is not running yet' : state === 'down' ? 'The plane is not answering' : undefined;
  return (
    <>
      <Island view="rooms" label="Rooms" glyph="tasks" note={note} />
      <Island view="threads" label="Threads" glyph="doc" note={note} />
    </>
  );
}

/** What a page says when the plane cannot be read: not set is a note, down is a fault. */
function PlaneSilent({ state, why, what }: { state: PlaneState; why?: string; what: string }) {
  return state === 'not-set'
    ? <p className="plane__state plane__state--unset">The plane is not running yet, so there are no {what} to show. When it starts on this machine, they appear here.</p>
    : <p className="plane__state plane__state--down" role="alert">The {what} cannot be shown: {why ?? 'the plane is not answering'}.</p>;
}

// ── words and times ──────────────────────────────────────────────────────────────────────────────

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : 'not yet');

const span = (s: number) => (s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)} m` : s < 86_400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86_400)} d`);

/** "now", "4 m", "3 h", "2 d", then the date: the age column of a list, as Cloudroom draws it. */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  return s < 7 * 86_400 ? span(s) : new Date(iso).toLocaleDateString();
}

/** "in 12 m" for a time ahead; "due now" once it has passed. */
export function until(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'not set';
  const s = Math.round((new Date(iso).getTime() - now) / 1000);
  return s < 60 ? 'due now' : `in ${span(s)}`;
}

const seconds = (a: string | null | undefined, b: string | null | undefined) => {
  if (!a || !b) return null;
  const s = (new Date(b).getTime() - new Date(a).getTime()) / 1000;
  return s < 0 ? null : s < 60 ? `${s.toFixed(s < 10 ? 1 : 0)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;
};

type Tone = 'live' | 'need' | 'wait' | 'done' | 'off' | 'bad';
/** A thread's state in one word and a colour: working, needs you, queued, done… */
export function threadStatus(t: Pick<PlaneThread, 'state'>): { word: string; tone: Tone } {
  switch (t.state) {
    case 'running': return { word: 'Working', tone: 'live' };
    case 'queued': return { word: 'Queued', tone: 'wait' };
    case 'waiting': return { word: 'Waiting', tone: 'wait' };
    case 'paused': return { word: 'Paused', tone: 'off' };
    case 'open': return { word: 'Needs you', tone: 'need' };
    case 'done': return { word: 'Done', tone: 'done' };
    case 'archived': return { word: 'Archived', tone: 'done' };
    case 'failed': return { word: 'Failed', tone: 'bad' };
    default: return { word: t.state, tone: 'off' };
  }
}
const LIVE_STATES = new Set(['running', 'queued', 'waiting']);

function roomHealth(room: PlaneRoom): { word: string; tone: Tone } {
  if (room.paused) return room.pause_reason === 'operator' ? { word: 'Switched off', tone: 'off' } : { word: 'Paused after failures', tone: 'bad' };
  if (room.running_threads > 0) return { word: 'Working', tone: 'live' };
  if (room.consecutive_failures > 0) return { word: `${room.consecutive_failures} failure${room.consecutive_failures === 1 ? '' : 's'} in a row`, tone: 'need' };
  if (room.stale) return { word: 'No proven success lately', tone: 'need' };
  return { word: 'Well', tone: 'done' };
}

/** The line under a thread's title: why it is open, what it is doing, or how it ended. */
function threadLine(t: PlaneThread): string {
  if (t.state === 'open') return t.verdict?.what ?? t.reason ?? '';
  return t.purpose ?? t.summary ?? t.reason ?? '';
}

/** A clock for the age column, ticking every half minute. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  return now;
}

// ── the page frame ───────────────────────────────────────────────────────────────────────────────

function Page({ title, count, onRefresh, busy, children }: { title: string; count?: number; onRefresh: () => void; busy?: boolean; children: React.ReactNode }) {
  return (
    <main className="chat tasks-view plane">
      <header className="tasks-view__header plane__header">
        <RoomsButton />
        <h1 className="tasks-view__title plane__title">{title}{count !== undefined && <span className="plane__count">{count}</span>}</h1>
        <button type="button" className="plane__icon-btn" onClick={onRefresh} aria-label={`Ask the plane again for the ${title.toLowerCase()}`} title="Ask the plane again" aria-busy={busy || undefined}>
          <Icon name="refresh" size={18} className={busy ? 'is-spinning' : undefined} />
        </button>
      </header>
      {children}
    </main>
  );
}

/** A list and what was opened from it: side by side on a wide screen, one at a time on a phone. */
function Split({ list, detail, open }: { list: React.ReactNode; detail: React.ReactNode; open: boolean }) {
  return (
    <div className={`plane-split${open ? ' has-detail' : ''}`}>
      <div className="plane-split__list">{list}</div>
      <div className="plane-split__detail">{detail}</div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="plane-empty"><p>{children}</p></div>;
}

// ── a thread in a list ───────────────────────────────────────────────────────────────────────────

/**
 * One thread in a list, drawn as Cloudroom draws its rows: a status dot, the title and its age, then the state, the
 * model and the purpose line. A sub-thread sits indented under its parent (`depth`). An archive button rides at the
 * row's end when `onArchive` is given, as Cloudroom's does; it is a sibling of the row, never a button in a button.
 */
export function ThreadRow({ thread: t, selected, onOpen, now, depth = 0, showProject = true, inPinned = false, onArchive, archiving }: {
  thread: PlaneThread; selected?: boolean; onOpen: (id: string) => void; now: number; depth?: number; showProject?: boolean; inPinned?: boolean;
  onArchive?: (t: PlaneThread) => void; archiving?: boolean;
}) {
  const s = threadStatus(t);
  const line = threadLine(t);
  const canArchive = !!onArchive && t.state !== 'archived' && t.state !== 'running';
  return (
    <li className={`pthread-row${depth ? ' pthread-row--child' : ''}`} style={depth ? { ['--depth' as string]: depth } : undefined}>
      <button type="button" className={`pthread${selected ? ' is-selected' : ''}`} aria-current={selected ? 'true' : undefined} onClick={() => onOpen(t.id)}>
        <span className={`pdot pdot--${s.tone}`} aria-hidden />
        <span className="pthread__body">
          <span className="pthread__top">
            <span className="pthread__title">{t.pinned && !inPinned && <span className="pthread__pin">Pinned · </span>}{depth > 0 && <span className="visually-hidden">sub-thread: </span>}{t.title}</span>
            <time className="pthread__when" dateTime={t.updated_at ?? undefined} title={when(t.updated_at)}>{ago(t.updated_at, now)}</time>
          </span>
          <span className="pthread__sub">
            <span className={`pchip pchip--${s.tone}`}>{s.word}</span>
            {showProject && t.project && <span className="pthread__project">{t.project}</span>}
            {t.model && <span className="pthread__project pthread__model">{t.model}</span>}
            {!!t.children && <span className="pthread__project">{t.children} sub-thread{t.children === 1 ? '' : 's'}</span>}
            {!!t.queued && <span className="pthread__project">{t.queued} queued</span>}
            {line && <span className="pthread__line">{line}</span>}
          </span>
        </span>
      </button>
      {canArchive && (
        <button type="button" className="pthread__act" onClick={() => onArchive!(t)} disabled={archiving}
          aria-label={`Archive the thread ${t.title}`} title="Archive this thread">
          <Icon name="archive" size={18} />
        </button>
      )}
      {!!onArchive && !canArchive && <span className="pthread__act pthread__act--none" aria-hidden />}
    </li>
  );
}

/** A group's heading: a button that folds the group away and opens it again, with its count. */
function GroupHead({ label, count, open, onToggle, id }: { label: string; count: number; open: boolean; onToggle: () => void; id: string }) {
  return (
    <h3 className="pgroup__head">
      <button type="button" className="pgroup__btn" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <Icon name={open ? 'chev_down' : 'chev_right'} size={14} opacity={0.7} />
        <span className="pgroup__label">{label}</span>
        <span className="plane__count">{count}</span>
        <span className="visually-hidden">{open ? ', tap to fold' : ', tap to open'}</span>
      </button>
    </h3>
  );
}

// ── the Threads page ─────────────────────────────────────────────────────────────────────────────

type Filter = 'active' | 'needs' | 'archived' | 'all';
const FILTERS: { id: Filter; label: string; test: (t: PlaneThread) => boolean }[] = [
  { id: 'active', label: 'Active', test: (t) => t.state !== 'archived' && t.state !== 'done' },
  { id: 'needs', label: 'Needs you', test: (t) => t.state === 'open' },
  { id: 'archived', label: 'Archived', test: (t) => t.state === 'archived' || t.state === 'done' },
  { id: 'all', label: 'All', test: () => true },
];
const byPinThenNewest = (a: PlaneThread, b: PlaneThread) =>
  Number(!!b.pinned) - Number(!!a.pinned) || (b.updated_at ?? '').localeCompare(a.updated_at ?? '');

export function ThreadsView() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  const [data, setData] = useState<Awaited<ReturnType<typeof planeApi.threads>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const onePane = useMedia(ONE_PANE);
  const now = useNow();
  const load = useCallback(async (q: string) => {
    setBusy(true);
    try { setData(await planeApi.threads(q)); setError(null); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { const t = setTimeout(() => load(query.trim()), query ? 250 : 0); return () => clearTimeout(t); }, [query, load]);
  // the list follows the plane while the page is open
  useEffect(() => { const t = setInterval(() => load(query.trim()), POLL_MS); return () => clearInterval(t); }, [query, load]);

  const all = data?.state === 'live' ? data.threads : [];
  const shown = useMemo(() => all.filter(FILTERS.find((f) => f.id === filter)!.test).sort(byPinThenNewest), [all, filter]);
  const groups = useMemo(() => groupThreads(shown), [shown]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, all.filter(f.test).length])), [all]);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const [archiving, setArchiving] = useState<string | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const archive = async (t: PlaneThread) => {
    setArchiving(t.id); setSaid(null);
    try { const r = await planeApi.threadAct(t.id, 'archive'); setSaid({ ok: true, text: r.message }); await load(query.trim()); }
    catch (e) { setSaid({ ok: false, text: `${t.title}: ${(e as Error).message}` }); }
    finally { setArchiving(null); }
  };

  const list = (
    <div className="plane-list">
      <form role="search" className="plane__search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="threads-search" className="visually-hidden">Search the threads</label>
        <span className="plane__search-icon" aria-hidden><Icon name="search" size={16} opacity={0.6} /></span>
        <input id="threads-search" type="search" className="plane__input" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search titles, purposes and messages" autoComplete="off" enterKeyHint="search" />
      </form>
      {data?.state === 'live' && (
        <div className="plane-tabs" role="tablist" aria-label="Which threads">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className={`plane-tab${filter === f.id ? ' is-on' : ''}`} onClick={() => setFilter(f.id)}>
              {f.label}<span className="plane-tab__n">{counts[f.id]}</span>
            </button>
          ))}
        </div>
      )}
      {error && <p className="plane__state plane__state--down" role="alert">The threads could not be read: {error}</p>}
      {!data && !error && <p className="plane__state">Asking the plane…</p>}
      {data && data.state !== 'live' && <PlaneSilent state={data.state} why={data.why} what="threads" />}
      {data?.state === 'live' && (shown.length === 0
        ? <p className="plane__state">{query.trim() ? 'No thread holds those words.' : filter === 'needs' ? 'Nothing needs you.' : filter === 'archived' ? 'No thread is archived yet.' : 'No thread is open to you.'}</p>
        : groups.map((g) => {
          const isOpen = !folded.has(g.key);
          const gid = `tgroup-${g.key.replace(/[^\w-]/g, '_')}`;
          return (
            <section key={g.key} className="pgroup" aria-label={g.label}>
              <GroupHead id={gid} label={g.label} count={g.rows.length} open={isOpen}
                onToggle={() => setFolded((f) => { const n = new Set(f); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })} />
              {isOpen && (
                <ul id={gid} className="plane__list plane__list--rows">
                  {g.rows.map(({ t, depth }) => (
                    <ThreadRow key={t.id} thread={t} depth={depth} showProject={g.key === '\u0000pinned'} inPinned={g.key === '\u0000pinned'} selected={t.id === open} onOpen={setOpen} now={now}
                      onArchive={archive} archiving={archiving === t.id} />
                  ))}
                </ul>
              )}
            </section>
          );
        }))}
      {said && <p className={`plane-said${said.ok ? '' : ' plane-said--bad'}`} role={said.ok ? 'status' : 'alert'}>{said.text}</p>}
    </div>
  );

  return (
    <Page title="Threads" count={data?.state === 'live' ? all.length : undefined} busy={busy} onRefresh={() => { load(query.trim()); usePlane.getState().check(); }}>
      <Split open={!!open} list={list} detail={open
        ? <ThreadDetail key={open} id={open} onBack={() => setOpen(null)} backLabel="Back to the threads" showBack={onePane} onOpenThread={setOpen} onChanged={() => load(query.trim())} />
        : <Empty>Choose a thread to read its output and act on it.</Empty>} />
    </Page>
  );
}

// ── one thread ───────────────────────────────────────────────────────────────────────────────────

/** The plane's verbs as buttons: verb, object, outcome. A verb the plane does not offer now is not drawn. */
const VERBS: Record<PlaneThreadVerb, { label: string; kind?: 'primary' | 'danger' }> = {
  retry: { label: 'Retry this thread', kind: 'primary' },
  resume: { label: 'Resume this thread', kind: 'primary' },
  stop: { label: 'Stop this run', kind: 'danger' },
  interrupt: { label: 'Interrupt this turn' },
  pause: { label: 'Pause this thread' },
  archive: { label: 'Archive this thread' },
  dismiss: { label: 'Dismiss this failure', kind: 'danger' },
  pin: { label: 'Pin it to the top' },
  unpin: { label: 'Unpin it' },
  hide: { label: 'Hide it from the list' },
  unhide: { label: 'Show it in the list again' },
};
const VERB_ORDER = Object.keys(VERBS) as PlaneThreadVerb[];

export function ThreadDetail({ id, onBack, backLabel, showBack, onOpenThread, onChanged }: {
  id: string; onBack: () => void; backLabel: string; showBack: boolean; onOpenThread: (id: string) => void; onChanged?: () => void;
}) {
  const [t, setT] = useState<PlaneThreadDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const outputRef = useRef<HTMLElement>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const now = useNow();

  const load = useCallback(async () => {
    try {
      const r = await planeApi.thread(id);
      if (r.state !== 'live' || !r.thread) { setError(r.why ?? 'the plane did not say'); return; }
      setT(r.thread); setError(null);
    } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { setT(null); setSaid(null); load(); }, [load]);
  // on a phone the opened thread takes the screen: its title takes the focus, so a reader hears where they are
  useEffect(() => { if (t && showBack) headRef.current?.focus({ preventScroll: false }); }, [t?.id, showBack]); // eslint-disable-line react-hooks/exhaustive-deps

  // a live thread is followed: new events every few seconds, and the whole thread again once it settles
  const live = !!t && LIVE_STATES.has(t.state);
  useEffect(() => {
    if (!live || !t) return;
    let next = t.events_next;
    const tick = setInterval(async () => {
      try {
        const r = await planeApi.events(id, next);
        if (r.state !== 'live') return;
        if (r.events?.length) {
          next = r.next ?? next;
          setT((cur) => cur ? { ...cur, events: [...cur.events, ...r.events!.filter((e) => e.seq > (cur.events.at(-1)?.seq ?? 0))], events_next: next } : cur);
        }
        if (r.thread && !LIVE_STATES.has(r.thread.state)) { load(); onChanged?.(); }
      } catch { /* the next tick asks again */ }
    }, LIVE_MS);
    return () => clearInterval(tick);
  }, [live, id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (verb: PlaneThreadVerb) => {
    setActing(verb); setSaid(null);
    try {
      const r = await planeApi.threadAct(id, verb);
      setSaid({ ok: true, text: r.message });
      await load(); onChanged?.();
      if (r.thread_id && r.thread_id !== id) onOpenThread(r.thread_id);
    } catch (e) { setSaid({ ok: false, text: (e as Error).message }); }
    finally { setActing(null); }
  };

  const back = showBack && (
    <button type="button" className="plane-back" onClick={onBack}><span aria-hidden>‹</span> {backLabel}</button>
  );
  if (error && !t) return <div className="plane-detail">{back}<p className="plane__state plane__state--down" role="alert">The thread could not be read: {error}</p></div>;
  if (!t) return <div className="plane-detail">{back}<p className="plane__state">Opening the thread…</p></div>;

  const s = threadStatus(t);
  const verbs = VERB_ORDER.filter((v) => t.actions.includes(v));
  return (
    <article className="plane-detail" aria-labelledby={`thread-${t.id}`}>
      {back}
      <header className="plane-detail__head">
        <h2 id={`thread-${t.id}`} className="plane-detail__title" tabIndex={-1} ref={headRef}>{t.title}</h2>
        <div className="plane-detail__chips">
          <span className={`pchip pchip--${s.tone}`}><span className={`pdot pdot--${s.tone}`} aria-hidden />{s.word}</span>
          {t.project && <span className="pchip">{t.project}</span>}
          {t.room_id && <span className="pchip">room {t.room_id}</span>}
          {t.trigger && <span className="pchip">{t.trigger === 'schedule' ? 'on its schedule' : t.trigger === 'manual' ? 'started by hand' : t.trigger}</span>}
        </div>
        <p className="plane__meta">
          updated {ago(t.updated_at, now) === 'now' ? 'just now' : `${ago(t.updated_at, now)} ago`}{t.seat ? ` · on ${t.seat}` : ''}{t.model ? ` · ${t.model}` : ''}{t.runs.length ? ` · ${t.runs.length} run${t.runs.length === 1 ? '' : 's'}` : ''}
        </p>
      </header>

      {verbs.length > 0 && (
        <div className="plane-actions" role="group" aria-label="What to do with this thread">
          {verbs.map((v) => (
            <button key={v} type="button" className={`plane-act${VERBS[v].kind ? ` plane-act--${VERBS[v].kind}` : ''}`} disabled={!!acting} onClick={() => act(v)}>
              {acting === v ? 'Asking the plane…' : VERBS[v].label}
            </button>
          ))}
        </div>
      )}
      {said && <p className={`plane-said${said.ok ? '' : ' plane-said--bad'}`} role={said.ok ? 'status' : 'alert'}>{said.text}</p>}

      {t.verdict && (
        <div className="plane-verdict" role="note">
          <p className="plane-verdict__what">{t.verdict.what}</p>
          <p className="plane-verdict__todo">{t.verdict.todo}</p>
          {t.events.length > 0 && <button type="button" className="plane-link" onClick={() => outputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Jump to the output</button>}
        </div>
      )}
      {t.summary && <div className="plane-verdict plane-verdict--done" role="note"><p className="plane-verdict__todo">{t.summary}</p></div>}
      {t.purpose && <p className="plane__line">{t.purpose}{t.progress !== null && t.progress !== undefined ? ` · ${Math.round(t.progress * 100)} % done` : ''}</p>}
      {t.pr && <a className="plane__pr" href={t.pr.url} target="_blank" rel="noreferrer noopener">Open pull request #{t.pr.number} on GitHub{t.pr.state ? ` · ${t.pr.state}` : ''}{t.pr.checks ? ` · checks ${t.pr.checks}` : ''}</a>}

      {(t.tree?.parent || (t.tree?.children.length ?? 0) > 0) && (
        <section className="plane-sec" aria-label="Related threads">
          <h3 className="plane-sec__title">Related threads</h3>
          <ul className="plane__list plane__list--rows">
            {t.tree?.parent && <ThreadRow thread={t.tree.parent} onOpen={onOpenThread} now={now} />}
            {t.tree?.children.map((c) => <ThreadRow key={c.id} thread={c} onOpen={onOpenThread} now={now} />)}
          </ul>
        </section>
      )}

      {t.runs.length > 0 && (
        <section className="plane-sec" aria-label="Runs">
          <h3 className="plane-sec__title">Runs</h3>
          <ol className="plane-runs">
            {t.runs.map((r) => (
              <li key={r.id} className="plane-run">
                <span className={`pdot pdot--${r.state !== 'ended' ? 'live' : r.exit_code === 0 || r.outcome === 'success' ? 'done' : 'bad'}`} aria-hidden />
                <span className="plane-run__what">Run {r.attempt}</span>
                <span className="plane-run__meta">
                  {[r.lane ?? r.harness, r.model, r.state !== 'ended' ? 'running' : r.outcome, r.exit_code !== null && r.exit_code !== undefined ? `exit ${r.exit_code}` : null,
                    seconds(r.started_at, r.ended_at), r.tokens_in ? `${r.tokens_in.toLocaleString()} tokens in` : null, r.started_at ? when(r.started_at) : null].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {t.proofs.length > 0 && (
        <section className="plane-sec" aria-label="Proofs">
          <h3 className="plane-sec__title">Proofs</h3>
          <ul className="plane-proofs">
            {t.proofs.map((p, i) => <li key={i} className={p.ok ? 'is-ok' : 'is-bad'}><span aria-hidden>{p.ok ? '✓' : '✗'}</span> {p.name}{p.detail ? ` · ${p.detail}` : ''}<span className="visually-hidden">{p.ok ? ' passed' : ' failed'}</span></li>)}
          </ul>
        </section>
      )}

      <section className="plane-sec" aria-label="Output" ref={outputRef}>
        <h3 className="plane-sec__title">Output{live && <span className="plane-live"> · following the run</span>}</h3>
        {t.events.length === 0 ? <p className="plane__state">Nothing has been said or run in this thread yet.</p> : <Transcript events={t.events} />}
        {(t.queue?.length ?? 0) > 0 && (
          <ul className="plane-queue">{t.queue!.map((m) => <li key={m.id}><span className="pchip pchip--wait">{m.state}</span> {m.text}</li>)}</ul>
        )}
      </section>

      {t.actions.includes('send') && <Reply id={t.id} onSent={async (m) => { setSaid({ ok: true, text: m }); await load(); onChanged?.(); }} />}
    </article>
  );
}

/** The thread's events, in order, as a transcript: messages as bubbles, commands and their output as blocks. */
function Transcript({ events }: { events: PlaneEvent[] }) {
  return <ol className="ptx">{events.map((e) => <TxEvent key={e.seq} e={e} />)}</ol>;
}

function TxEvent({ e }: { e: PlaneEvent }) {
  const d = e.data ?? {};
  const at = <time className="ptx__at" dateTime={e.at} title={when(e.at)}>{new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>;
  switch (e.type) {
    case 'run.started':
      return <li className="ptx__divider"><span>{d.summary ?? 'a run started'}{d.lane ? ` · ${d.lane}` : ''}</span>{at}</li>;
    case 'user.message':
      return <li className="ptx__msg ptx__msg--user"><div className="ptx__bubble">{d.text ?? d.summary}</div>{at}</li>;
    case 'agent.message':
      return (
        <li className={`ptx__msg ptx__msg--agent${d.kind === 'agent.error' ? ' is-bad' : ''}`}>
          <div className="ptx__bubble md">{d.text ? <Markdown text={String(d.text)} /> : d.summary}</div>{at}
        </li>
      );
    case 'tool.call':
      return <li className="ptx__step"><span className="ptx__glyph" aria-hidden>›</span><span className="ptx__tool">{d.tool ?? 'tool'}</span> <span className="ptx__sum">{d.summary}</span>{at}</li>;
    case 'tool.result': {
      const text = String(d.text ?? d.summary ?? '');
      return (
        <li className={`ptx__out${d.is_error ? ' is-bad' : ''}`}>
          <div className="ptx__out-head"><span>{d.tool ? `${d.tool} answered` : 'output'}{d.kind === 'command.output_truncated' ? ' (cut short by the plane)' : ''}</span>{at}</div>
          <pre className="ptx__pre">{text || '(no output)'}</pre>
        </li>
      );
    }
    case 'verdict': {
      const ok = d.verdict === 'success' || d.verdict === 'proven';
      return <li className={`ptx__sys ${ok ? 'is-ok' : 'is-bad'}`}><span>{d.summary}{d.exit_code !== undefined ? ` · exit ${d.exit_code}` : ''}</span>{at}</li>;
    }
    case 'proof.result':
      return <li className={`ptx__sys ${d.ok === false ? 'is-bad' : 'is-ok'}`}><span>{d.ok === false ? '✗' : '✓'} {d.summary ?? d.name}</span>{at}</li>;
    default:
      return <li className="ptx__sys"><span>{readable(e)}</span>{at}</li>;
  }
}

/** A plane event's summary in words, where the plane gave only its kind. */
function readable(e: PlaneEvent): string {
  const d = e.data ?? {};
  if (d.kind === 'retry.scheduled') return `a retry is set${d.attempt ? ` (run ${d.attempt})` : ''}${d.in_s ? ` in ${Math.round(d.in_s / 60)} min` : ''}`;
  return String(d.summary ?? e.type);
}

function Reply({ id, onSent }: { id: string; onSent: (message: string) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    const v = text.trim();
    if (!v || busy) return;
    setBusy(true); setError(null);
    try { const r = await planeApi.reply(id, v); setText(''); onSent(r.message); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <form className="plane-reply" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <label htmlFor={`reply-${id}`} className="visually-hidden">Write to this thread</label>
      <textarea id={`reply-${id}`} className="plane-reply__input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write to this thread"
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      <button type="submit" className="plane-act plane-act--primary" disabled={busy || !text.trim()}>{busy ? 'Sending…' : 'Send to the thread'}</button>
      {error && <p className="plane-said plane-said--bad" role="alert">{error}</p>}
    </form>
  );
}

// ── the Rooms page ───────────────────────────────────────────────────────────────────────────────

function RoomRow({ room, selected, onOpen, now }: { room: PlaneRoom; selected?: boolean; onOpen: (id: string) => void; now: number }) {
  const h = roomHealth(room);
  return (
    <li>
      <button type="button" className={`pthread${selected ? ' is-selected' : ''}`} aria-current={selected ? 'true' : undefined} onClick={() => onOpen(room.id)}>
        <span className={`pdot pdot--${h.tone}`} aria-hidden />
        <span className="pthread__body">
          <span className="pthread__top">
            <span className="pthread__title">{room.title}</span>
            <time className="pthread__when" title={`last proven ${when(room.last_success_at)}`}>{room.last_success_at ? ago(room.last_success_at, now) : '—'}</time>
          </span>
          <span className="pthread__sub">
            <span className={`pchip pchip--${h.tone}`}>{h.word}</span>
            <span className="pthread__project">{room.open_threads} open · {room.running_threads} running</span>
            <span className="pthread__line">{room.paused ? 'off until switched on' : `next ${until(room.next_due_at, now)}`} · {room.schedule?.human ?? 'no schedule'}</span>
          </span>
        </span>
      </button>
    </li>
  );
}

/** Rooms by project, as threads are; a list of one project (or none) needs no headings. */
function roomGroups(rooms: PlaneRoom[]): { label: string; rooms: PlaneRoom[] }[] {
  const by = new Map<string, PlaneRoom[]>();
  for (const r of rooms) by.set(r.project ?? '', [...(by.get(r.project ?? '') ?? []), r]);
  if (by.size <= 1) return [{ label: '', rooms }];
  return [...by.entries()].sort(([a], [b]) => Number(a === '') - Number(b === '') || a.localeCompare(b)).map(([k, v]) => ({ label: k || 'No project', rooms: v }));
}

function NeedRow({ need, onOpen }: { need: PlaneNeed; onOpen: (n: PlaneNeed) => void }) {
  const can = !!(need.thread_id || need.room_id);
  return (
    <li>
      <button type="button" className="pthread pthread--need" onClick={() => onOpen(need)} disabled={!can}>
        <span className="pdot pdot--need" aria-hidden />
        <span className="pthread__body">
          <span className="pthread__top"><span className="pthread__title pthread__title--wrap">{need.sentence}</span></span>
          <span className="pthread__sub"><span className="pthread__line">since {when(need.since)}{can ? ` · tap to open the ${need.thread_id ? 'thread' : 'room'}` : ''}</span></span>
        </span>
      </button>
    </li>
  );
}

export function RoomsView() {
  const [data, setData] = useState<Awaited<ReturnType<typeof planeApi.rooms>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // what is open: a room, and a thread opened from a need or from the room's own list
  const [room, setRoom] = useState<string | null>(null);
  const [thread, setThread] = useState<string | null>(null);
  const onePane = useMedia(ONE_PANE);
  const now = useNow();
  const load = useCallback(async () => {
    setBusy(true);
    try { setData(await planeApi.rooms()); setError(null); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
    usePlane.getState().check();
  }, []);
  useEffect(() => { load(); const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);

  const openNeed = (n: PlaneNeed) => {
    if (n.thread_id) { setRoom(n.room_id); setThread(n.thread_id); }
    else if (n.room_id) { setThread(null); setRoom(n.room_id); }
  };

  const list = (
    <div className="plane-list">
      {error && <p className="plane__state plane__state--down" role="alert">The rooms could not be read: {error}</p>}
      {!data && !error && <p className="plane__state">Asking the plane…</p>}
      {data && data.state !== 'live' && <PlaneSilent state={data.state} why={data.why} what="rooms" />}
      {data?.state === 'live' && (
        <>
          <section aria-labelledby="needs-you">
            <h2 id="needs-you" className="plane__section">Needs you{data.needs.length > 0 && <span className="plane__count">{data.needs.length}</span>}</h2>
            {data.needsWhy ? <p className="plane__state plane__state--down">Not shown: {data.needsWhy}.</p>
              : data.needs.length === 0 ? <p className="plane__state">Nothing needs you.</p>
              : <ul className="plane__list plane__list--rows">{data.needs.map((n) => <NeedRow key={n.id} need={n} onOpen={openNeed} />)}</ul>}
          </section>
          <section aria-labelledby="the-rooms">
            <h2 id="the-rooms" className="plane__section">The rooms<span className="plane__count">{data.rooms.length}</span></h2>
            {data.rooms.length === 0 ? <p className="plane__state">No room is open to you.</p>
              : roomGroups(data.rooms).map((g) => (
                <div key={g.label} className="pgroup">
                  {g.label && <h3 className="pgroup__head pgroup__head--still"><span className="pgroup__label">{g.label}</span><span className="plane__count">{g.rooms.length}</span></h3>}
                  <ul className="plane__list plane__list--rows">{g.rooms.map((r) => <RoomRow key={r.id} room={r} now={now} selected={r.id === room && !thread} onOpen={(id) => { setThread(null); setRoom(id); }} />)}</ul>
                </div>
              ))}
          </section>
        </>
      )}
    </div>
  );

  const detail = thread
    ? <ThreadDetail key={thread} id={thread} showBack={onePane || !!room} backLabel={room ? 'Back to the room' : 'Back to the rooms'}
        onBack={() => setThread(null)} onOpenThread={setThread} onChanged={load} />
    : room
      ? <RoomDetail key={room} id={room} showBack={onePane} onBack={() => setRoom(null)} onOpenThread={setThread} onChanged={load} />
      : <Empty>Choose a room to see its threads, run it now or switch it off.</Empty>;

  return (
    <Page title="Rooms" count={data?.state === 'live' ? data.rooms.length : undefined} busy={busy} onRefresh={load}>
      <Split open={!!(room || thread)} list={list} detail={detail} />
    </Page>
  );
}

function RoomDetail({ id, showBack, onBack, onOpenThread, onChanged }: { id: string; showBack: boolean; onBack: () => void; onOpenThread: (id: string) => void; onChanged: () => void }) {
  const [r, setR] = useState<{ room: PlaneRoomDetail; threads: PlaneThread[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const now = useNow();
  const load = useCallback(async () => {
    try {
      const a = await planeApi.room(id);
      if (a.state !== 'live' || !a.room) { setError(a.why ?? 'the plane did not say'); return; }
      setR({ room: a.room, threads: [...(a.threads ?? [])].sort(byPinThenNewest) }); setError(null);
    } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const act = async (verb: 'run' | 'pause' | 'resume') => {
    setActing(verb); setSaid(null);
    try {
      const a = await planeApi.roomAct(id, verb);
      setSaid({ ok: true, text: a.message });
      await load(); onChanged();
      if (verb === 'run' && a.thread_id) onOpenThread(a.thread_id);
    } catch (e) { setSaid({ ok: false, text: (e as Error).message }); }
    finally { setActing(null); }
  };

  const back = showBack && <button type="button" className="plane-back" onClick={onBack}><span aria-hidden>‹</span> Back to the rooms</button>;
  if (error && !r) return <div className="plane-detail">{back}<p className="plane__state plane__state--down" role="alert">The room could not be read: {error}</p></div>;
  if (!r) return <div className="plane-detail">{back}<p className="plane__state">Opening the room…</p></div>;

  const room = r.room;
  const h = roomHealth(room);
  const facts: [string, React.ReactNode][] = [
    ['Schedule', room.schedule?.human ?? 'no schedule'],
    ['Next run', room.paused ? 'when it is switched on' : `${when(room.next_due_at)} (${until(room.next_due_at, now)})`],
    ['Last proven', when(room.last_success_at)],
    ['Failures in a row', String(room.consecutive_failures)],
  ];
  if (room.seat) facts.push(['Runs on', room.seat]);
  if (room.kind) facts.push(['Kind', room.kind]);
  if (room.model) facts.push(['Model', room.model]);
  if (room.timeout) facts.push(['Time limit', `${Math.round(room.timeout / 60)} min`]);
  if (room.writer_detail) facts.push(['Writer', `${room.writer_detail.id}${room.writer_detail.proofs?.length ? ` · proves ${room.writer_detail.proofs.join(', ')}` : ''}`]);
  if (room.command) facts.push(['Command', <code key="c" className="plane-code">{room.command}</code>]);

  return (
    <article className="plane-detail" aria-labelledby={`room-${room.id}`}>
      {back}
      <header className="plane-detail__head">
        <h2 id={`room-${room.id}`} className="plane-detail__title">{room.title}</h2>
        <div className="plane-detail__chips">
          <span className={`pchip pchip--${h.tone}`}><span className={`pdot pdot--${h.tone}`} aria-hidden />{h.word}</span>
          {room.project && <span className="pchip">{room.project}</span>}
          <span className="pchip">{room.open_threads} open · {room.running_threads} running</span>
        </div>
      </header>
      <div className="plane-actions" role="group" aria-label="What to do with this room">
        <button type="button" className="plane-act plane-act--primary" disabled={!!acting || room.running_threads > 0} onClick={() => act('run')}>
          {acting === 'run' ? 'Starting…' : room.running_threads > 0 ? 'It is running now' : 'Run it now'}
        </button>
        {room.paused
          ? <button type="button" className="plane-act" disabled={!!acting} onClick={() => act('resume')}>{acting === 'resume' ? 'Asking the plane…' : 'Switch it back on, on its schedule'}</button>
          : <button type="button" className="plane-act" disabled={!!acting} onClick={() => act('pause')}>{acting === 'pause' ? 'Asking the plane…' : 'Switch it off until you turn it on'}</button>}
      </div>
      {said && <p className={`plane-said${said.ok ? '' : ' plane-said--bad'}`} role={said.ok ? 'status' : 'alert'}>{said.text}</p>}
      <dl className="plane-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {room.prompt && (
        <details className="plane-prompt">
          <summary>Read its prompt{room.prompt_path ? ` (${room.prompt_path})` : ''}</summary>
          <pre className="ptx__pre">{room.prompt}</pre>
        </details>
      )}
      <section className="plane-sec" aria-label="Its threads">
        <h3 className="plane-sec__title">Its threads<span className="plane__count">{r.threads.length}</span></h3>
        {r.threads.length === 0 ? <p className="plane__state">It has not run yet.</p>
          : <ul className="plane__list plane__list--rows">{r.threads.map((t) => <ThreadRow key={t.id} thread={t} onOpen={onOpenThread} now={now} />)}</ul>}
      </section>
    </article>
  );
}
