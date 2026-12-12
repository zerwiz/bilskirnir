import { useCallback, useEffect, useState } from 'react';
import { create } from 'zustand';
import { planeApi, type PlaneNeed, type PlaneRoom, type PlaneState, type PlaneThread } from '../../lib/configApi';
import { RoomsButton } from '../Sidebar';
import { Island } from '../config/Island';

const POLL_MS = 30_000;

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

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : 'not yet');

function Page({ title, onRefresh, children }: { title: string; onRefresh: () => void; children: React.ReactNode }) {
  return (
    <main className="chat tasks-view plane">
      <header className="tasks-view__header">
        <RoomsButton />
        <h1 className="tasks-view__title plane__title">{title}</h1>
        <button type="button" className="link-btn plane__btn" onClick={onRefresh}>Ask the plane again</button>
      </header>
      <div className="tasks-view__scroll"><div className="tasks-view__inner plane__inner">{children}</div></div>
    </main>
  );
}

export function RoomsView() {
  const [data, setData] = useState<Awaited<ReturnType<typeof planeApi.rooms>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setData(await planeApi.rooms()); setError(null); } catch (e) { setError((e as Error).message); }
    usePlane.getState().check();
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <Page title="Rooms" onRefresh={load}>
      {error && <p className="plane__state plane__state--down" role="alert">The rooms could not be read: {error}</p>}
      {!data && !error && <p className="plane__state">Asking the plane…</p>}
      {data && data.state !== 'live' && <PlaneSilent state={data.state} why={data.why} what="rooms" />}
      {data?.state === 'live' && (
        <>
          <section aria-labelledby="needs-you">
            <h2 id="needs-you" className="plane__section">Needs you</h2>
            {data.needsWhy ? <p className="plane__state plane__state--down">Not shown: {data.needsWhy}.</p>
              : data.needs.length === 0 ? <p className="plane__state">Nothing needs you.</p>
              : <ul className="plane__list">{data.needs.map((n) => <NeedRow key={n.id} need={n} />)}</ul>}
          </section>
          <section aria-labelledby="the-rooms">
            <h2 id="the-rooms" className="plane__section">The rooms</h2>
            {data.rooms.length === 0 ? <p className="plane__state">No room is open to you.</p>
              : <ul className="plane__list">{data.rooms.map((r) => <RoomRow key={r.id} room={r} />)}</ul>}
          </section>
        </>
      )}
    </Page>
  );
}

function NeedRow({ need }: { need: PlaneNeed }) {
  return (
    <li className="plane__card plane__card--need">
      <p className="plane__line">{need.sentence}</p>
      <p className="plane__meta">since {when(need.since)}</p>
    </li>
  );
}

function RoomRow({ room }: { room: PlaneRoom }) {
  const health = room.paused ? (room.pause_reason === 'operator' ? 'off' : 'paused') : room.stale ? 'stale' : room.consecutive_failures > 0 ? 'failing' : 'well';
  const words = { off: 'switched off', paused: 'paused after three failures', stale: 'no proven success lately', failing: `${room.consecutive_failures} failure${room.consecutive_failures === 1 ? '' : 's'} in a row`, well: 'well' }[health];
  return (
    <li className="plane__card">
      <div className="plane__row">
        <span className="plane__name">{room.title}</span>
        <span className={`plane__chip plane__chip--${health}`}>{words}</span>
      </div>
      <p className="plane__meta">
        {room.schedule?.human ?? 'no schedule'} · next {room.paused ? 'when it is switched on' : when(room.next_due_at)} · last proven {when(room.last_success_at)}
        {room.seat ? ` · on ${room.seat}` : ''}
      </p>
      <p className="plane__meta">{room.open_threads} open · {room.running_threads} running</p>
    </li>
  );
}

export function ThreadsView() {
  const [query, setQuery] = useState('');
  const [data, setData] = useState<Awaited<ReturnType<typeof planeApi.threads>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async (q: string) => {
    try { setData(await planeApi.threads(q)); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { const t = setTimeout(() => load(query.trim()), query ? 250 : 0); return () => clearTimeout(t); }, [query, load]);
  return (
    <Page title="Threads" onRefresh={() => { load(query.trim()); usePlane.getState().check(); }}>
      <form role="search" className="plane__search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="threads-search" className="plane__label">Search the threads</label>
        <input id="threads-search" type="search" className="plane__input" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Words in a title, a purpose or a message" autoComplete="off" />
      </form>
      {error && <p className="plane__state plane__state--down" role="alert">The threads could not be read: {error}</p>}
      {!data && !error && <p className="plane__state">Asking the plane…</p>}
      {data && data.state !== 'live' && <PlaneSilent state={data.state} why={data.why} what="threads" />}
      {data?.state === 'live' && (data.threads.length === 0
        ? <p className="plane__state">{query.trim() ? 'No thread holds those words.' : 'No thread is open to you.'}</p>
        : <ul className="plane__list">{data.threads.map((t) => <ThreadRow key={t.id} thread={t} />)}</ul>)}
    </Page>
  );
}

function ThreadRow({ thread: t }: { thread: PlaneThread }) {
  return (
    <li className="plane__card">
      <div className="plane__row">
        <span className="plane__name">{t.title}</span>
        <span className={`plane__chip plane__chip--${t.state}`}>{t.state}</span>
        {t.activity && t.activity !== t.state && <span className="plane__chip">{t.activity}</span>}
      </div>
      {t.purpose && <p className="plane__line">{t.purpose}{t.progress !== null ? ` · ${Math.round(t.progress * 100)} % done` : ''}</p>}
      {t.verdict && <p className="plane__line plane__line--verdict">{t.verdict.what} {t.verdict.todo}</p>}
      <p className="plane__meta">updated {when(t.updated_at)}{t.seat ? ` · on ${t.seat}` : ''}</p>
      {t.pr && <a className="plane__pr" href={t.pr.url} target="_blank" rel="noreferrer noopener">Open pull request #{t.pr.number} on GitHub · {t.pr.state}{t.pr.checks ? ` · checks ${t.pr.checks}` : ''}</a>}
    </li>
  );
}
