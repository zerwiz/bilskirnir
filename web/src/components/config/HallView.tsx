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
    <main className="chat tasks-view house-view">
      <header className="tasks-view__header">
        <RoomsButton />
        <div className="tasks-view__title">The house</div>
        <button type="button" className="link-btn plane__btn" onClick={load}>Read the house again</button>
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
          {report?.lanes && (
            <section className="nornir-machine" aria-label="The heavy lanes">
              <div className="section-label">Heavy lanes{report.lanes.status === 'ok' && report.lanes.count ? ` · ${report.lanes.count} on this machine` : ''}</div>
              <div className="panel-card nornir-card">
                {report.lanes.status === 'silent' ? <div className="panel-empty">The heavy lanes could not be read: {report.lanes.reason}</div> : (
                  <div className="nornir-scroll">
                    <table className="nornir-table">
                      <thead><tr><th>Lane</th><th>State</th><th>Held by</th><th>For</th></tr></thead>
                      <tbody>{report.lanes.rows.map((l) => (
                        <tr key={l.lane}><td>{l.lane}</td><td>{l.state}</td><td>{l.name || (l.state === 'free' ? 'nobody' : 'not said')}</td><td>{l.running || (l.state === 'free' ? '—' : 'not said')}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
                {report.lanes.source && <div className="panel-empty">The count comes from: {report.lanes.source}.</div>}
              </div>
            </section>
          )}
          {report?.models && (
            <section className="nornir-machine" aria-label="The model catalogue">
              <div className="section-label">Models this machine can reach{report.models.status === 'ok' ? ` · ${report.models.providers.length} providers` : ''}</div>
              <div className="panel-card nornir-card">
                {report.models.status === 'silent' ? <div className="panel-empty">The model catalogue could not be read: {report.models.reason}</div> : (
                  <div className="nornir-scroll">
                    <table className="nornir-table">
                      <thead><tr><th>Provider</th><th>Models</th></tr></thead>
                      <tbody>{report.models.providers.map((p) => <tr key={p.provider}><td><code>{p.provider}</code></td><td>{p.models}</td></tr>)}</tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
