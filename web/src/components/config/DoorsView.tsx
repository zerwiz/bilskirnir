import { useCallback, useEffect, useState } from 'react';
import { doorsApi, type HouseDoor } from '../../lib/configApi';
import './ui';
import { RoomsButton } from '../Sidebar';

const WORD: Record<HouseDoor['state'], string> = { up: 'up', down: 'down', 'not-set-up': 'not set up', unknown: 'set up, not asked' };

/** The house's doors: what each gives, whether it answers, and the command that raises it. */
export function DoorsView() {
  const [doors, setDoors] = useState<HouseDoor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try { setDoors((await doorsApi.get()).doors); setError(null); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <main className="chat tasks-view">
      <header className="tasks-view__header">
        <RoomsButton />
        <div className="tasks-view__title">Doors</div>
        <button type="button" className="link-btn link-btn--small" onClick={load} disabled={busy}>{busy ? 'Asking…' : 'Ask again'}</button>
      </header>
      <div className="tasks-view__scroll">
        <div className="tasks-view__inner">
          {error && <div className="panel-card"><div className="panel-empty">The doors could not be asked: {error}</div></div>}
          {!doors && !error ? <div className="cfg-empty">Knocking on every door…</div> : (
            <div className="panel-card">
              {doors?.map((d) => (
                <div className="cfg-row door-row" key={d.id}>
                  <div className="cfg-row__text">
                    <div className="cfg-row__title">{d.name}</div>
                    <div className="cfg-row__sub">{d.gives}. {d.detail}</div>
                    {d.state !== 'up' && <code className="door-row__raise">{d.raise}</code>}
                  </div>
                  <span className={`task-chip nornir-chip${d.state === 'up' ? ' is-working' : d.state === 'down' ? ' is-fail' : ''}`}>{WORD[d.state]}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
