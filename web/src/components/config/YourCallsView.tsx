import { useCallback, useEffect, useState } from 'react';
import { callsApi, type Call, type CallAnswered } from '../../lib/configApi';
import { RoomsButton } from '../Sidebar';
import '../../styles/calls.css';

/**
 * Your calls: every decision only the operator can make, one card each — the question, its options with the
 * recommended one first, what it blocks and where it is written. A tap picks, a second tap sends; the answer is
 * written back to that place and the arm is told.
 */

const REFRESH_MS = 60_000;

/** The option the recommendation names goes first and says so. */
function ordered(call: Call): { text: string; recommended: boolean }[] {
  const rec = call.recommend.toLowerCase();
  const marked = call.options.map((text) => ({ text, recommended: rec.startsWith(text.toLowerCase()) }));
  return marked.sort((a, b) => Number(b.recommended) - Number(a.recommended));
}

function CallCard({ call, onAnswered }: { call: Call; onAnswered: (question: string, done: CallAnswered) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [own, setOwn] = useState('');
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (answer: string) => {
    setBusy(true); setError(null);
    try { onAnswered(call.question, await callsApi.answer(call.id, answer)); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <li className="call" data-call={call.id}>
      <h3 className="call__question">{call.question}</h3>
      {call.recommend
        ? <p className="call__rec"><strong>Recommended:</strong> {call.recommend}</p>
        : <p className="call__rec is-none">No recommendation is on record.</p>}
      <div className="call__options">
        {ordered(call).map((o) => (
          <button key={o.text} type="button" disabled={busy} aria-pressed={picked === o.text}
            className={`call__option${o.recommended ? ' is-recommended' : ''}`} onClick={() => { setPicked(o.text); setWriting(false); }}>
            {o.text}
          </button>
        ))}
        <button type="button" disabled={busy} aria-pressed={writing} className="call__option is-own" onClick={() => { setWriting(!writing); setPicked(null); }}>
          Answer in your own words
        </button>
      </div>
      {picked && (
        <div className="call__confirm">
          <button type="button" className="call__send" disabled={busy} onClick={() => send(picked)}>{busy ? 'Writing…' : `Send answer: ${picked}`}</button>
          <button type="button" className="call__option" disabled={busy} onClick={() => setPicked(null)}>Cancel this choice</button>
        </div>
      )}
      {writing && (
        <div className="call__confirm">
          <textarea className="call__own" value={own} maxLength={600} rows={3} aria-label={`Your answer to: ${call.question}`} onChange={(e) => setOwn(e.target.value)} />
          <button type="button" className="call__send" disabled={busy || !own.trim()} onClick={() => send(own.trim())}>{busy ? 'Writing…' : 'Send your answer'}</button>
        </div>
      )}
      {error && <p className="call__error" role="alert">{error}</p>}
      <p className="call__meta">
        {call.blocks && <span className="call__blocks">Blocks: {call.blocks}</span>}
        <span className="call__source">{call.id} · {call.where} · {call.source}</span>
      </p>
    </li>
  );
}

export function YourCallsView() {
  const [calls, setCalls] = useState<Call[] | null>(null);
  const [unread, setUnread] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ question: string; answered: CallAnswered }[]>([]);
  const [older, setOlder] = useState(false);

  const load = useCallback(async () => {
    try { const r = await callsApi.get(); setCalls(r.calls); setUnread(r.unread); setError(null); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, REFRESH_MS); return () => clearInterval(t); }, [load]);
  // the page has its own address (#calls), so the phone can keep it
  useEffect(() => {
    if (location.hash !== '#calls') history.replaceState(null, '', '#calls');
    return () => { if (location.hash === '#calls') history.replaceState(null, '', location.pathname + location.search); };
  }, []);

  const answered = (question: string, a: CallAnswered) => {
    setDone((d) => [{ question, answered: a }, ...d]);
    setCalls((c) => c?.filter((x) => x.id !== a.id) ?? null);
    void load();
  };
  const first = calls?.filter((c) => c.kind !== 'section') ?? [];
  const rest = calls?.filter((c) => c.kind === 'section') ?? [];
  const list = (of: Call[]) => <ul className="call-list">{of.map((c) => <CallCard key={c.id} call={c} onAnswered={answered} />)}</ul>;

  return (
    <main className="chat tasks-view calls-view">
      <header className="tasks-view__header">
        <RoomsButton />
        <div className="tasks-view__title calls-view__title">Your calls</div>
        <span className="calls-view__count">{calls ? `${first.length} waiting` : ''}</span>
      </header>
      <div className="tasks-view__scroll">
        <div className="tasks-view__inner">
          {error && <p className="call__error" role="alert">{error}</p>}
          {done.map((d) => (
            <p key={d.answered.id} className="call-done" role="status">
              <strong>{d.answered.id} answered: {d.answered.answer}.</strong> {d.answered.shipNote} {d.answered.wakeNote}
            </p>
          ))}
          {!calls && !error && <p className="calls-view__empty">Reading your calls…</p>}
          {calls && !first.length && <p className="calls-view__empty">No open call is waiting on you.</p>}
          {list(first)}
          {rest.length > 0 && (
            <>
              <button type="button" className="call__option calls-view__older" aria-expanded={older} onClick={() => setOlder(!older)}>
                {older ? 'Hide' : 'Show'} {rest.length} older questions from plans and audits
              </button>
              {older && list(rest)}
            </>
          )}
          {unread.length > 0 && <p className="call__error">Could not read: {unread.join('; ')}</p>}
        </div>
      </div>
    </main>
  );
}
