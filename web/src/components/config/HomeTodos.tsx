import { useCallback, useEffect, useState } from 'react';
import { todosApi, type TodoReport } from '../../lib/configApi';
import './ui';

const REFRESH_MS = 60_000;

/** The home's to-do beside the hall's errands: read from the house, never copied, changed where it lives. */
export function HomeTodos() {
  const [report, setReport] = useState<TodoReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setReport(await todosApi.get()); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, REFRESH_MS); return () => clearInterval(t); }, [load]);

  return (
    <section className="home-todos">
      <div className="section-label section-label--row">
        <span>Your to-do{report?.status === 'ok' ? ` · ${report.todos.length} open · from ${report.source === 'board' ? 'the board' : 'the home’s list'}` : ''}</span>
        <button type="button" className="link-btn link-btn--small" onClick={load}>Refresh</button>
      </div>
      <div className="panel-card">
        {error ? <div className="panel-empty">The to-do could not be read: {error}</div>
          : !report ? <div className="panel-empty">Reading the to-do…</div>
          : report.status === 'silent' ? <div className="panel-empty">The to-do could not be read: {report.reason}</div>
          : report.todos.length === 0 ? <div className="panel-empty">Nothing is open.</div>
          : report.todos.map((t) => (
            <div className="cfg-row" key={t.id}>
              <div className="cfg-row__text">
                <div className="cfg-row__title">{t.title}</div>
                <div className="cfg-row__sub">{[t.lane, t.due ? `due ${t.due.slice(0, 10)}` : ''].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
          ))}
      </div>
    </section>
  );
}
