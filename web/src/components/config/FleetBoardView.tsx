import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fleetBoardApi, type FleetBoard, type FleetClaim, type FleetMachine, type FleetTellReport, type FleetVerb } from '../../lib/configApi';
import { RoomsButton } from '../Sidebar';
import { relative } from './NornirView';
import '../../styles/fleet.css';

/**
 * The Fleet board (plan 419 parts 7 and 8). Beside each machine: how much room it has (cores, load, heat, memory,
 * swap, GPU, and the workers against its budget) and whether the governor holds new work there, and why. Below: every
 * agent's claimed task with its progress, its wait and its PR. And one line to every agent, or every agent on one
 * machine: stop, pause, resume, report, or anything he writes — previewed (who it reaches) before it is sent.
 */

const REFRESH_MS = 30_000;
type Tone = 'ok' | 'warn' | 'bad' | 'none';
type WorkFilter = 'working' | 'silent' | 'done' | 'all';

const VERB_LABEL: Record<FleetVerb, string> = { stop: 'Stop', pause: 'Pause', resume: 'Resume', report: 'Ask to report', say: 'Say' };
const VERB_WHAT: Record<FleetVerb, string> = {
  stop: 'finish the step, commit, write where they stopped, start nothing new',
  pause: 'stop at a safe point and wait for Resume',
  resume: 'go on with their tasks',
  report: 'write where they are on this board',
  say: 'your own words',
};

const gb = (mb: number | null | undefined) => (mb == null ? '?' : `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB`);
const pct = (n: number | null | undefined) => (n == null ? '?' : `${Math.round(n)} %`);

function Meter({ label, value, fill, tone, hint }: { label: string; value: string; fill: number | null; tone: Tone; hint?: string }) {
  return (
    <div className={`fleet-meter is-${tone}`} title={hint}>
      <div className="fleet-meter__top"><span className="fleet-meter__label">{label}</span><span className="fleet-meter__value">{value}</span></div>
      <div className="fleet-meter__bar" aria-hidden><span style={{ width: `${Math.max(0, Math.min(100, fill ?? 0))}%` }} /></div>
    </div>
  );
}

function stateChip(state: FleetMachine['state'], reachable: boolean) {
  if (!reachable) return <span className="fleet-chip is-bad">Silent</span>;
  if (state === 'hold') return <span className="fleet-chip is-bad">Holding new work</span>;
  if (state === 'room') return <span className="fleet-chip is-ok">Has room</span>;
  return <span className="fleet-chip">Not measured</span>;
}

function claimFor(claims: FleetClaim[], m: FleetMachine, thread: string | null, cwd: string | null) {
  return claims.find((c) => (c.state === 'held' || c.state === 'stale') && ((thread && c.thread === thread) || (cwd && c.errand === cwd && (c.machine === m.host || !c.machine))));
}

function MachineCard({ m, claims, onTell }: { m: FleetMachine; claims: FleetClaim[]; onTell: (verb: FleetVerb, machine: string) => void }) {
  const cores = m.cores ?? 0;
  const load5 = m.load?.['5m'] ?? null;
  const ratio = cores && load5 != null ? load5 / cores : null;
  const k = m.agents?.by_kind;
  const list = m.agents?.list ?? [];
  return (
    <section className={`fleet-machine${m.state === 'hold' ? ' is-hold' : ''}${!m.reachable ? ' is-silent' : ''}`} aria-label={m.host}>
      <header className="fleet-machine__head">
        <h3 className="fleet-machine__name">{m.host}</h3>
        {m.here && <span className="fleet-machine__here">the hall’s machine</span>}
        {stateChip(m.state, m.reachable)}
      </header>
      {!m.reachable ? (
        <p className="fleet-machine__why">It did not answer: {m.error || 'no reason given'}. Its room and its agents are unknown.</p>
      ) : (
        <>
          {m.reasons.length > 0 && (
            <ul className="fleet-reasons">{m.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          )}
          <div className="fleet-meters">
            <Meter label="Workers" value={m.budget ? `${m.workers ?? '?'} of ${m.budget}${m.slots_left != null ? ` · ${m.slots_left > 0 ? `${m.slots_left} free` : 'none free'}` : ''}` : `${m.workers ?? '?'} · no budget set`}
              fill={m.budget && m.workers != null ? (100 * m.workers) / m.budget : null}
              tone={!m.budget || m.workers == null ? 'none' : m.workers >= m.budget ? 'bad' : m.workers >= m.budget - 1 ? 'warn' : 'ok'}
              hint={`Cloudroom threads and Ymir workers, against hosts.${m.host}.builders in the home’s fleet registry`} />
            <Meter label="CPU load" value={load5 != null ? `${load5.toFixed(1)} on ${cores} cores` : '?'} fill={ratio != null ? (100 * ratio) / 1.5 : null}
              tone={ratio == null ? 'none' : ratio >= 1.25 ? 'bad' : ratio >= 0.9 ? 'warn' : 'ok'} hint="the 5-minute load; the governor holds at 1.25 per core" />
            <Meter label="Heat" value={m.temp_c != null ? `${Math.round(m.temp_c)} °C` : 'no sensor'} fill={m.temp_c != null ? m.temp_c : null}
              tone={m.temp_c == null ? 'none' : m.temp_c >= 90 ? 'bad' : m.temp_c >= 80 ? 'warn' : 'ok'} hint="the hottest CPU sensor; the governor holds at 90 °C" />
            <Meter label="Memory free" value={`${gb(m.memory?.available_mb)} of ${gb(m.memory?.total_mb)}`} fill={m.memory?.available_pct != null ? 100 - m.memory.available_pct : null}
              tone={m.memory?.available_pct == null ? 'none' : m.memory.available_pct < 10 ? 'bad' : m.memory.available_pct < 20 ? 'warn' : 'ok'} hint="the governor holds below 10 % free" />
            <Meter label="Swap used" value={m.swap?.total_mb ? `${pct(m.swap.used_pct)} of ${gb(m.swap.total_mb)}` : 'no swap'} fill={m.swap?.used_pct ?? null}
              tone={!m.swap?.total_mb || m.swap.used_pct == null ? 'none' : m.swap.used_pct >= 60 ? 'bad' : m.swap.used_pct >= 40 ? 'warn' : 'ok'} hint="the governor holds at 60 %" />
            {(m.gpus ?? []).map((g, i) => (
              <Meter key={`${g.name}${i}`} label={`GPU${(m.gpus?.length ?? 0) > 1 ? ` ${i + 1}` : ''}`} hint={g.name}
                value={`${g.use_pct != null ? `${Math.round(g.use_pct)} %` : '?'} · ${gb(g.mem_used_mb)} of ${gb(g.mem_total_mb)}${g.temp_c != null ? ` · ${Math.round(g.temp_c)} °C` : ''}`}
                fill={g.use_pct} tone={g.temp_c != null && g.temp_c >= 85 ? 'bad' : g.use_pct != null && g.use_pct >= 90 ? 'warn' : 'ok'} />
            ))}
            {m.disk?.home && (
              <Meter label="Disk free" value={`${m.disk.home.free_gb} GB`} fill={m.disk.home.used_pct}
                tone={m.disk.home.used_pct >= 95 ? 'bad' : m.disk.home.used_pct >= 85 ? 'warn' : 'ok'} />
            )}
          </div>
          <details className="fleet-agents">
            <summary>
              {m.agents_total ?? 0} agents: {k?.cloudroom ?? 0} Cloudroom, {k?.ymir ?? 0} Ymir, {k?.other ?? 0} other
              {m.heavy_state === 'hold' && <span className="fleet-agents__heavy"> · heavy jobs wait</span>}
            </summary>
            {list.length === 0 ? <p className="fleet-empty">No agent is running here.</p> : (
              <ul className="fleet-agent-list">
                {list.map((a) => {
                  const c = claimFor(claims, m, a.thread, a.cwd);
                  return (
                    <li key={a.pid} className="fleet-agent">
                      <span className={`fleet-kind is-${a.kind}`}>{a.kind === 'cloudroom' ? 'Cloudroom' : a.kind === 'ymir' ? 'Ymir' : 'other'}</span>
                      <span className="fleet-agent__name">{a.thread ?? a.cwd ?? a.harness}</span>
                      <span className="fleet-agent__meta">{a.harness}{a.rss_mb != null ? ` · ${a.rss_mb} MB` : ''}</span>
                      {c ? <span className="fleet-agent__task">{c.task || c.key}{c.progress ? ` — ${c.progress}` : ''}</span>
                        : <span className="fleet-agent__task is-unclaimed">no task on the board</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </details>
          <div className="fleet-machine__acts">
            <button type="button" className="fleet-btn" onClick={() => onTell('report', m.host)}>Ask {m.host}’s agents to report</button>
            <button type="button" className="fleet-btn" onClick={() => onTell('pause', m.host)}>Pause {m.host}’s agents</button>
            <button type="button" className="fleet-btn" onClick={() => onTell('resume', m.host)}>Resume {m.host}’s agents</button>
          </div>
        </>
      )}
    </section>
  );
}

function ClaimRow({ c, now }: { c: FleetClaim; now: number }) {
  const p = c.pct != null && c.pct !== '' ? Number(c.pct) : null;
  const when = c.state === 'done' ? c.finished : c.updated ?? c.heartbeat;
  return (
    <li className={`fleet-claim is-${c.state}`}>
      <div className="fleet-claim__top">
        <span className={`fleet-chip${c.state === 'held' ? ' is-ok' : c.state === 'stale' ? ' is-bad' : ''}`}>
          {c.state === 'held' ? 'Working' : c.state === 'stale' ? 'Gone quiet' : c.state === 'done' ? 'Done' : 'Let go'}
        </span>
        <span className="fleet-claim__task">{c.task || c.key}</span>
        <span className="fleet-claim__age">{relative(when ?? undefined, now)}</span>
      </div>
      <div className="fleet-claim__who">
        {[c.machine, c.agent || c.seat, c.errand && c.errand !== c.thread ? c.errand : null, c.repo || c.project, c.branch].filter(Boolean).join(' · ')}
        {c.task && <span className="fleet-claim__key"> · {c.key}</span>}
      </div>
      {(c.progress || p != null) && (
        <div className="fleet-claim__progress">
          {p != null && <div className="fleet-meter__bar" aria-label={`${p} % done`}><span style={{ width: `${Math.min(100, p)}%` }} /></div>}
          {c.progress && <span>{c.progress}{p != null ? ` (${p} %)` : ''}</span>}
        </div>
      )}
      {c.waiting && <div className="fleet-claim__waiting">Waiting for: {c.waiting}</div>}
      {c.pr && <a className="fleet-claim__pr" href={c.pr} target="_blank" rel="noreferrer">{c.pr.replace(/^https:\/\/github\.com\//, '')}</a>}
    </li>
  );
}

function TalkPanel({ machines, ask, setAsk }: { machines: FleetMachine[]; ask: { verb: FleetVerb; machine: string } | null; setAsk: (a: { verb: FleetVerb; machine: string } | null) => void }) {
  const [machine, setMachine] = useState('');
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<FleetTellReport | null>(null);
  const [result, setResult] = useState<FleetTellReport | null>(null);
  const [busy, setBusy] = useState<'preview' | 'send' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verb, setVerb] = useState<FleetVerb | null>(null);
  const ref = useRef<HTMLElement>(null);

  const startPreview = useCallback(async (v: FleetVerb, mach: string) => {
    setVerb(v); setMachine(mach); setResult(null); setError(null); setPreview(null); setBusy('preview');
    try { setPreview(await fleetBoardApi.tell({ verb: v, machine: mach || undefined, text: v === 'say' ? text : undefined, dryRun: true })); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  }, [text]);

  useEffect(() => {
    if (!ask) return;
    void startPreview(ask.verb, ask.machine);
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setAsk(null);
  }, [ask, setAsk, startPreview]);

  const send = async () => {
    if (!verb) return;
    setBusy('send'); setError(null);
    try { setResult(await fleetBoardApi.tell({ verb, machine: machine || undefined, text: verb === 'say' ? text : undefined })); setPreview(null); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  };

  const reach = preview?.targets.filter((t) => t.result === 'would send') ?? [];
  const miss = preview?.targets.filter((t) => t.result !== 'would send') ?? [];
  const count = (kind: string) => reach.filter((t) => t.kind === kind).length;
  const where = machine ? `on ${machine}` : 'in the fleet';

  return (
    <section className="fleet-talk" ref={ref} aria-labelledby="fleet-talk-title">
      <h2 className="fleet-section__title" id="fleet-talk-title">Talk to every agent</h2>
      <div className="fleet-talk__row">
        <label className="fleet-talk__label" htmlFor="fleet-talk-machine">To</label>
        <select id="fleet-talk-machine" className="fleet-select" value={machine} onChange={(e) => { setMachine(e.target.value); setPreview(null); }}>
          <option value="">every agent on every machine</option>
          {machines.map((m) => <option key={m.host} value={m.host}>every agent on {m.host}</option>)}
        </select>
      </div>
      <div className="fleet-talk__verbs">
        {(['report', 'pause', 'resume', 'stop'] as FleetVerb[]).map((v) => (
          <button key={v} type="button" className={`fleet-btn${v === 'stop' ? ' is-danger' : ''}${verb === v && preview ? ' is-on' : ''}`} disabled={!!busy} onClick={() => startPreview(v, machine)}>
            {VERB_LABEL[v]}<span className="fleet-btn__note">{VERB_WHAT[v]}</span>
          </button>
        ))}
      </div>
      <div className="fleet-talk__say">
        <textarea className="fleet-input" rows={2} placeholder="Or write your own line to them" value={text} onChange={(e) => { setText(e.target.value); if (verb === 'say') setPreview(null); }} aria-label="Your own line to the agents" />
        <button type="button" className="fleet-btn" disabled={!!busy || !text.trim()} onClick={() => startPreview('say', machine)}>Say it</button>
      </div>
      {busy === 'preview' && <p className="fleet-empty">Finding every agent {where}…</p>}
      {error && <p className="fleet-error">{error}</p>}
      {preview && verb && (
        <div className="fleet-confirm" role="group" aria-label="Confirm">
          <p className="fleet-confirm__what"><strong>{VERB_LABEL[verb]}</strong> reaches {reach.length} agent{reach.length === 1 ? '' : 's'} {where}: {count('herdr')} Ymir pane{count('herdr') === 1 ? '' : 's'}, {count('cloudroom')} Cloudroom thread{count('cloudroom') === 1 ? '' : 's'}{count('arm') ? `, ${count('arm')} arm holder${count('arm') === 1 ? '' : 's'} to carry it` : ''}.</p>
          <p className="fleet-confirm__line">“{preview.text}”</p>
          {miss.length > 0 && <ul className="fleet-reasons">{miss.map((t) => <li key={`${t.machine}${t.target}`}>Not reached: {t.target} — {t.detail}</li>)}</ul>}
          <div className="fleet-confirm__acts">
            <button type="button" className={`fleet-btn is-primary${verb === 'stop' ? ' is-danger' : ''}`} disabled={!!busy || reach.length === 0} onClick={send}>
              {busy === 'send' ? 'Sending…' : `Send to ${reach.length} agent${reach.length === 1 ? '' : 's'}`}
            </button>
            <button type="button" className="fleet-btn" disabled={!!busy} onClick={() => { setPreview(null); setVerb(null); }}>Cancel</button>
          </div>
        </div>
      )}
      {result && (
        <div className="fleet-result">
          <p className="fleet-confirm__what">
            {VERB_LABEL[result.verb]}: {result.targets.filter((t) => t.result === 'sent' || t.result === 'handed').length} of {result.targets.length} took it.
          </p>
          <ul className="fleet-result__list">
            {result.targets.map((t) => (
              <li key={`${t.machine}${t.target}`} className={t.result === 'sent' || t.result === 'handed' ? 'is-ok' : 'is-bad'}>
                <span className="fleet-result__target">{t.machine} · {t.target}</span>
                <span className="fleet-result__state">{t.result}{t.detail ? ` — ${t.detail}` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function FleetBoardView() {
  const [board, setBoard] = useState<FleetBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<WorkFilter>('working');
  const [ask, setAsk] = useState<{ verb: FleetVerb; machine: string } | null>(null);

  const load = useCallback(async (fresh: boolean) => {
    setBusy(true);
    try { setBoard(await fleetBoardApi.get(fresh)); setError(null); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(false); const t = setInterval(() => load(false), REFRESH_MS); return () => clearInterval(t); }, [load]);
  // the page has its own address (#fleet), so the phone can keep it and the back button leaves it
  useEffect(() => {
    if (location.hash !== '#fleet') history.replaceState(null, '', '#fleet');
    return () => { if (location.hash === '#fleet') history.replaceState(null, '', location.pathname + location.search); };
  }, []);

  const now = board?.at ?? Date.now();
  const machines = board?.machines ?? [];
  const claims = board?.claims ?? [];
  const shown = useMemo(() => claims.filter((c) => filter === 'all' || (filter === 'done' ? c.state === 'done' || c.state === 'released' : filter === 'silent' ? c.state === 'stale' : c.state === 'held')), [claims, filter]);
  const holding = machines.filter((m) => m.state === 'hold').length;
  const silent = machines.filter((m) => !m.reachable).length;
  const working = claims.filter((c) => c.state === 'held').length;
  const quiet = claims.filter((c) => c.state === 'stale').length;

  return (
    <main className="chat tasks-view fleet-view">
      <header className="tasks-view__header">
        <RoomsButton />
        <div className="tasks-view__title fleet-view__title">Fleet board</div>
        <span className="fleet-view__measured">{board ? `measured ${relative(board.generated_at, Date.now())}` : ''}</span>
        <button type="button" className="fleet-btn fleet-btn--small" onClick={() => load(true)} disabled={busy}>{busy ? 'Measuring…' : 'Measure now'}</button>
      </header>
      <div className="tasks-view__scroll">
        <div className="tasks-view__inner fleet-inner">
          {error && <p className="fleet-error">The board could not be read: {error}</p>}
          {!board && !error && <p className="fleet-empty">Measuring every machine…</p>}
          {board && (
            <>
              <p className="fleet-summary">
                {machines.length} machines · <span className={holding ? 'fleet-bad' : ''}>{holding} holding new work</span>
                {silent > 0 && <> · <span className="fleet-bad">{silent} silent</span></>} · {working} task{working === 1 ? '' : 's'} in hand
                {quiet > 0 && <> · <span className="fleet-bad">{quiet} claim{quiet === 1 ? '' : 's'} gone quiet</span></>}
              </p>
              <h2 className="fleet-section__title">Room on each machine</h2>
              <div className="fleet-machines">
                {machines.map((m) => <MachineCard key={m.host} m={m} claims={claims} onTell={(verb, machine) => setAsk({ verb, machine })} />)}
              </div>
              <div className="fleet-section__head">
                <h2 className="fleet-section__title">Work on the board</h2>
                <div className="segmented" role="tablist" aria-label="Which work">
                  {([['working', `In hand ${working}`], ['silent', `Gone quiet ${quiet}`], ['done', 'Done today'], ['all', 'All']] as [WorkFilter, string][]).map(([f, label]) => (
                    <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? 'is-active' : ''} onClick={() => setFilter(f)}>{label}</button>
                  ))}
                </div>
              </div>
              {shown.length === 0 ? (
                <p className="fleet-empty">{filter === 'working' ? 'No agent has claimed a task. An agent claims one with bin/fleet/governor.sh start task:<slug> before it begins.' : 'Nothing here yet.'}</p>
              ) : <ul className="fleet-claims">{shown.map((c) => <ClaimRow key={`${c.key}:${c.role}`} c={c} now={now} />)}</ul>}
              {(filter === 'silent' || filter === 'all') && (board.stale_hidden ?? 0) > 0 && (
                <p className="fleet-empty">{board.stale_hidden} more claim{board.stale_hidden === 1 ? '' : 's'} went quiet over a day ago and {board.stale_hidden === 1 ? 'is' : 'are'} counted, not listed. A claim with no heartbeat for 2 hours is offered to the next agent, never stolen.</p>
              )}
              <TalkPanel machines={machines} ask={ask} setAsk={setAsk} />
            </>
          )}
        </div>
      </div>
    </main>
  );
}
