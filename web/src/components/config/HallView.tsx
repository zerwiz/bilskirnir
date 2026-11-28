import { useCallback, useEffect, useState } from 'react';
import { hallApi, type HallReport } from '../../lib/configApi';
import './ui';
import { SendOut } from './SendOut';
import { RoomsButton } from '../Sidebar';

const REFRESH_MS = 15_000;

/** The house as it stands: who holds the arm, and every seat on this machine. Read-only. */
export function HallView() {
  const [report, setReport] = useState<HallReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setReport(await hallApi.get()); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, REFRESH_MS); return () => clearInterval(t); }, [load]);
  const seats = report?.seats;
  const arm = report?.arm;

  return (
    <main className="chat tasks-view">
      <header className="tasks-view__header">
        <RoomsButton />
        <div className="tasks-view__title">The house</div>
        <button type="button" className="link-btn link-btn--small" onClick={load}>Refresh</button>
      </header>
      <div className="tasks-view__scroll">
        <div className="tasks-view__inner nornir-inner">
          {error && <div className="panel-card"><div className="panel-empty">The house could not be read: {error}</div></div>}
          {!report && !error && <div className="cfg-empty">Looking over the house…</div>}
          <SendOut />
          {arm && (
            <section className="nornir-machine">
              <div className="section-label">The arm</div>
              <div className="panel-card">
                <div className="panel-empty">
                  {arm.status === 'held' && arm.holder
                    ? `${arm.holder.seat} holds it${arm.holder.host ? ` on ${arm.holder.host}` : ''}${arm.holder.charter ? ` · ${arm.holder.charter}` : ''} · heard ${arm.holder.heartbeat_age_s ?? '?'} s ago`
                    : arm.status === 'vacant' ? `Nobody holds the arm: ${arm.reason}` : `The arm could not be asked: ${arm.reason}`}
                </div>
              </div>
            </section>
          )}
          {seats && (
            <section className="nornir-machine">
              <div className="section-label">Seats on this machine{seats.status === 'ok' ? ` · ${seats.rows.length}` : ''}</div>
              <div className="panel-card nornir-card">
                {seats.status === 'silent' ? <div className="panel-empty">The seats could not be read: {seats.reason}</div> : (
                  <div className="nornir-scroll">
                    <table className="nornir-table">
                      <thead><tr><th>Seat</th><th>Agent</th><th>State</th><th>Where</th></tr></thead>
                      <tbody>{seats.rows.map((s) => (
                        <tr key={s.pane}><td><code>{s.pane}</code></td><td>{s.agent}</td><td>{s.status}</td><td className="nornir-job__cmd"><code>{s.cwd}</code></td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
                {seats.unread > 0 && <div className="panel-empty">{seats.unread} row(s) of the door’s answer could not be read.</div>}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
