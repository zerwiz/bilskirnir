import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { meetingsApi, type Meeting, type MeetingList, type MeetingDetail } from '../../lib/configApi';
import { RoomsButton } from '../Sidebar';
import '../../styles/meetings.css';

/**
 * Meetings: send a note-taker into a call by its link, watch what is said, take it out, and read the transcript
 * afterwards. The note-taker waits in the call's lobby until the host admits it.
 */

const REFRESH_MS = 30_000;
const LIVE_MS = 5_000;

function SendForm({ disabled, onSent }: { disabled: boolean; onSent: (m: Meeting) => void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [confidential, setConfidential] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { onSent(await meetingsApi.send({ url: url.trim(), title: title.trim(), confidential })); setUrl(''); setTitle(''); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <form className="meet-send" onSubmit={submit}>
      <label>Meeting link
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" required />
      </label>
      <label>Name (optional)
        <input type="text" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="meet-send__check">
        <input type="checkbox" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} /> Mark confidential
      </label>
      <button type="submit" className="meet-btn is-primary" disabled={disabled || busy || !url.trim()}>
        {busy ? 'Sending…' : 'Send the note-taker to this meeting'}
      </button>
      {error && <p className="meet-error" role="alert">{error}</p>}
    </form>
  );
}

function Detail({ id, onChange }: { id: string; onChange: () => void }) {
  const [m, setM] = useState<MeetingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setM(await meetingsApi.show(id)); setError(null); }
    catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!m?.bot) return;
    const t = setInterval(load, LIVE_MS);
    return () => clearInterval(t);
  }, [m?.bot, load]);

  const stop = async () => {
    setBusy(true);
    try { await meetingsApi.stop(id); await load(); onChange(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  if (error && !m) return <p className="meet-error" role="alert">{error}</p>;
  if (!m) return <p className="meet-quiet">Reading the meeting…</p>;
  return (
    <div className="meet-detail">
      {m.bot && (
        <>
          <button type="button" className="meet-btn" disabled={busy} onClick={stop}>
            {busy ? 'Taking it out…' : 'Take the note-taker out and keep the transcript'}
          </button>
          <p className="meet-quiet">{m.status ? `Note-taker: ${m.status.replace(/_/g, ' ')}` : m.why}</p>
          {m.live.length
            ? <ol className="meet-lines">{m.live.map((l, i) => <li key={i}>{l.replace(/\*\*/g, '')}</li>)}</ol>
            : <p className="meet-quiet">Nothing heard yet.</p>}
        </>
      )}
      {m.transcript && <pre className="meet-transcript">{m.transcript.replace(/\*\*/g, '')}</pre>}
      {!m.bot && !m.transcript && <p className="meet-quiet">This meeting has no transcript.</p>}
      {error && <p className="meet-error" role="alert">{error}</p>}
    </div>
  );
}

export function MeetingsView() {
  const [data, setData] = useState<MeetingList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setData(await meetingsApi.get()); setError(null); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, REFRESH_MS); return () => clearInterval(t); }, [load]);
  // the page has its own address (#meetings), so the phone can keep it
  useEffect(() => {
    if (location.hash !== '#meetings') history.replaceState(null, '', '#meetings');
    return () => { if (location.hash === '#meetings') history.replaceState(null, '', location.pathname + location.search); };
  }, []);

  return (
    <main className="chat tasks-view meet-view">
      <header className="tasks-view__header">
        <RoomsButton />
        <div className="tasks-view__title meet-view__title">Meetings</div>
        <span className="meet-view__count">{data ? `${data.meetings.length} kept` : ''}</span>
      </header>
      <div className="tasks-view__scroll">
        <div className="tasks-view__inner">
          {error && <p className="meet-error" role="alert">{error}</p>}
          <SendForm disabled={data !== null && !data.engine.ok} onSent={(m) => { setOpen(m.id); void load(); }} />
          {data && !data.engine.ok && <p className="meet-error">No note-taker can be sent now: {data.engine.why}.</p>}
          {!data && !error && <p className="meet-quiet">Reading your meetings…</p>}
          {data && !data.meetings.length && <p className="meet-quiet">No meeting is kept yet.</p>}
          <ul className="meet-list">
            {data?.meetings.map((m) => (
              <li key={m.id} className="meet">
                <button type="button" className="meet__head" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
                  <span className="meet__title">{m.title}</span>
                  <span className="meet__meta">
                    {m.date}{m.bot ? ' · note-taker sent' : m.has_transcript ? ' · transcript' : ''}{m.classification !== 'internal' ? ` · ${m.classification}` : ''}
                  </span>
                </button>
                {open === m.id && <Detail id={m.id} onChange={load} />}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}
