import { useCallback, useEffect, useState } from 'react';
import { doorsApi, type DoorCheck, type HouseDoor } from '../../lib/configApi';
import './ui';
import { RoomsButton } from '../Sidebar';

const WORD: Record<HouseDoor['state'], string> = { up: 'up', down: 'down', 'not-set-up': 'not set up', unknown: 'not checked yet' };

/** Each door's check button: verb, object, outcome. The bell's sends a real notice, so it says so. */
const CHECK: Record<string, string> = {
  bell: 'Send a test notice to your phone',
  gimle: 'Check the board and its tokens',
  composio: 'Check the Composio key',
  calendar: 'Read the calendar now',
  engine: 'Ask the engine if it answers',
  hands: 'Ask the toolbox if it answers',
  records: 'Ask the gateway if it answers',
  voice: 'Ask the voice engine if it answers',
  speech: 'Ask the speaking voice if it answers',
};

/** The house's doors: what each gives, whether it answers, the command that raises it, and a check for each, now. */
export function DoorsView() {
  const [doors, setDoors] = useState<HouseDoor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, DoorCheck | { error: string }>>({});
  const load = useCallback(async () => {
    setBusy(true);
    try { setDoors((await doorsApi.get()).doors); setError(null); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const check = async (id: string) => {
    setChecking(id);
    try {
      const r = await doorsApi.check(id);
      setChecks((c) => ({ ...c, [id]: r }));
      setDoors((ds) => ds?.map((d) => (d.id === id ? r.door : d)) ?? ds);
    } catch (e) { setChecks((c) => ({ ...c, [id]: { error: (e as Error).message } })); }
    finally { setChecking(null); }
  };

  return (
    <main className="chat tasks-view">
      <header className="tasks-view__header">
        <RoomsButton />
        <div className="tasks-view__title">Doors</div>
        <button type="button" className="door-btn" onClick={load} disabled={busy}>{busy ? 'Asking…' : 'Ask every door again'}</button>
      </header>
      <div className="tasks-view__scroll">
        <div className="tasks-view__inner">
          {error && <div className="panel-card"><div className="panel-empty">The doors could not be asked: {error}</div></div>}
          {!doors && !error ? <div className="cfg-empty">Knocking on every door…</div> : (
            <div className="panel-card">
              {doors?.map((d) => {
                const c = checks[d.id];
                return (
                  <div className="cfg-row door-row" key={d.id}>
                    <div className="cfg-row__text">
                      <div className="cfg-row__title">{d.name}</div>
                      <div className="cfg-row__sub">{d.gives}. {d.detail}</div>
                      {d.state !== 'up' && <code className="door-row__raise">{d.raise}</code>}
                      {c && (
                        <p className={`door-row__answer${'error' in c || !c.ok ? ' is-bad' : ''}`} role="status">
                          {'error' in c ? `The check could not run: ${c.error}` : `${c.answer} (checked ${new Date(c.at).toLocaleTimeString()})`}
                        </p>
                      )}
                      <button type="button" className="door-btn door-row__check" onClick={() => check(d.id)} disabled={!!checking}>
                        {checking === d.id ? 'Checking…' : CHECK[d.id] ?? `Ask ${d.name} if it answers`}
                      </button>
                    </div>
                    <span className={`task-chip nornir-chip${d.state === 'up' ? ' is-working' : d.state === 'down' ? ' is-fail' : ''}`}>{WORD[d.state]}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
