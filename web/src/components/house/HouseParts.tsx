/**
 * HouseParts — the pieces every screen repeats, in the house cloth (plan 259 §15.15).
 *
 * One React set, self-contained (React only, no store, no app import), so Hlidskjalf and Landviði's web widgets can
 * take the same file. Styles live in `styles/house-parts.css` and read the cloth's tokens only (`--ymir-*`).
 *
 *   <StatusChip state="down" />                  glyph + word, never colour alone
 *   <Panel title state="cached" ageS road>       live · cached (with its age) · down (naming the road) ·
 *                                                unset (naming the value) · off (by choice, never red)
 *   <ThreadRow title purpose state activityS>    one thread in a list
 *   <LeftSidebar sections needs onSearch>        §15.10's left sidebar
 *   <SideTabs tabs current onSelect>             the right sidebar's tabs (an ARIA tablist with arrow keys)
 *   <ActButton label busy done onAct>            a verb-object button with its busy and done words
 *   <EmptyState> <LoadingState> <ErrorState>     what, why, how — never a bare "Error"
 *
 * The gallery (`?gallery`, HouseGallery.tsx) shows each in every state at 1440 and 390 px.
 */
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export type ChipState =
  | 'live' | 'ok' | 'working' | 'needs' | 'idle' | 'cached' | 'down' | 'failed' | 'unset' | 'off' | 'unknown';

const STATES: Record<ChipState, [glyph: string, word: string, tone: 'ok' | 'warn' | 'danger' | 'info' | 'unset' | 'off']> = {
  live: ['●', 'live', 'ok'],
  ok: ['●', 'working as it should', 'ok'],
  working: ['◐', 'working', 'warn'],
  needs: ['◆', 'needs you', 'warn'],
  idle: ['○', 'idle', 'info'],
  cached: ['◑', 'cached', 'warn'],
  down: ['✕', 'not answering', 'danger'],
  failed: ['✕', 'failed', 'danger'],
  unset: ['◌', 'not set', 'unset'],
  off: ['–', 'off, by your choice', 'off'],
  unknown: ['?', 'unknown', 'unset'],
};

/** 'now', '40 s', '4 m', '3 h', '2 d' — or 'unknown' when it was never measured (never 0). */
export function age(seconds: number | null | undefined): string {
  if (seconds == null || Number.isNaN(seconds)) return 'unknown';
  const s = Math.max(0, Math.floor(seconds));
  if (s < 5) return 'now';
  if (s >= 86400) return `${Math.floor(s / 86400)} d`;
  if (s >= 3600) return `${Math.floor(s / 3600)} h`;
  if (s >= 60) return `${Math.floor(s / 60)} m`;
  return `${s} s`;
}

export function StatusChip({ state, word }: { state: ChipState | string; word?: string }) {
  const [glyph, def, tone] = STATES[state as ChipState] ?? STATES.unknown;
  return (
    <span className={`hp-chip hp-chip--${tone}`} data-state={state}>
      <span className="hp-chip__glyph" aria-hidden="true">{glyph}</span>
      {word ?? def}
    </span>
  );
}

export type PanelState = 'live' | 'cached' | 'down' | 'unset' | 'off';

/** A panel that says what it knows and how it knows it. Children are drawn only when there is something to show
 *  (live, cached). `road` names what did not answer; `value` names what is not set; `how` says what to do. */
export function Panel(props: {
  title: string; state: PanelState; ageS?: number | null; road?: string; value?: string; how?: string;
  action?: ReactNode; children?: ReactNode;
}) {
  const { title, state, ageS, road, value, how, action, children } = props;
  const headId = useId();
  const note = state === 'live' ? (ageS != null ? `live · read ${age(ageS)} ago` : 'live')
    : state === 'cached' ? `cached · read ${age(ageS)} ago`
    : state === 'down' ? 'not answering' : state === 'unset' ? 'not set' : 'off';
  return (
    <section className={`hp-panel hp-panel--${state}`} aria-labelledby={headId}>
      <header className="hp-panel__head">
        <h2 className="hp-panel__title" id={headId}>{title}</h2>
        <span className="hp-panel__note">{note}</span>
        {action}
      </header>
      <div className="hp-panel__body">
        {state === 'cached' && (
          <p className="hp-panel__say"><StatusChip state="cached" word="not live" /> {road || 'the source did not answer now'}</p>
        )}
        {(state === 'live' || state === 'cached') && children}
        {state === 'down' && <p className="hp-panel__say"><StatusChip state="down" /> Not answering: {road || 'the source'}.</p>}
        {state === 'unset' && <p className="hp-panel__say"><StatusChip state="unset" /> Not set: <code>{value || 'a value'}</code>.</p>}
        {state === 'off' && <p className="hp-panel__say"><StatusChip state="off" /> Turned off, by your choice.</p>}
        {how && state !== 'live' && state !== 'cached' && <p className="hp-panel__how">{how}</p>}
      </div>
    </section>
  );
}

/** One thread in a list: title, purpose line, status, last activity; progress only when it is a number. */
export function ThreadRow(props: {
  title: string; purpose?: string; state?: ChipState; activityS?: number | null; progress?: number | null;
  reason?: string; current?: boolean; href?: string; onOpen?: () => void;
}) {
  const { title, purpose, state = 'idle', activityS, progress, reason, current, href, onOpen } = props;
  const p = typeof progress === 'number' ? Math.max(0, Math.min(100, Math.round(progress))) : null;
  const inner = (
    <>
      <span className="hp-row__title">{title}</span>
      {purpose && <span className="hp-row__purpose">{purpose}</span>}
      {p != null && (
        <span className="hp-row__bar" role="progressbar" aria-label="progress" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${p}%` }} />
        </span>
      )}
      {reason && <span className="hp-row__reason">{reason}</span>}
    </>
  );
  return (
    <li className={`hp-row${current ? ' is-current' : ''}`}>
      {href ? (
        <a className="hp-row__link" href={href} aria-current={current ? 'page' : undefined}>{inner}</a>
      ) : (
        <button type="button" className="hp-row__link" onClick={onOpen} aria-current={current ? 'true' : undefined}>{inner}</button>
      )}
      <span className="hp-row__meta">
        <StatusChip state={state} />
        <span className="hp-row__when" title="last activity">{age(activityS)}</span>
      </span>
    </li>
  );
}

export type SideLink = { key: string; text: string; current?: boolean; href?: string; onOpen?: () => void };

/** §15.10's left sidebar: Needs you (unknown, never 0), a labelled search, grouped links; folds on a phone. */
export function LeftSidebar(props: {
  sections: { heading: string; items: SideLink[] }[]; needs?: number | null; onNeeds?: () => void;
  query?: string; onSearch?: (q: string) => void; label?: string;
}) {
  const { sections, needs, onNeeds, query = '', onSearch, label = 'Projects, rooms and threads' } = props;
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const searchId = useId();
  return (
    <aside className={`hp-side${open ? ' is-open' : ''}`} aria-label={label}>
      <button type="button" className="hp-side__fold" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
        {open ? 'Hide the projects' : 'Show the projects'}
      </button>
      <div className="hp-side__body" id={bodyId}>
        {onNeeds && (
          <button type="button" className={`hp-side__needs${needs === 0 ? ' is-quiet' : ''}`} onClick={onNeeds}>
            Needs you <b>{needs == null ? 'unknown' : needs}</b>
          </button>
        )}
        {onSearch && (
          <form role="search" className="hp-side__search" onSubmit={(e) => { e.preventDefault(); onSearch(new FormData(e.currentTarget).get('q') as string); }}>
            <label className="hp-sr" htmlFor={searchId}>Search threads</label>
            <input id={searchId} name="q" defaultValue={query} placeholder="Search threads" />
          </form>
        )}
        <nav aria-label={label}>
          {sections.map((s) => (
            <div key={s.heading}>
              <h3 className="hp-side__group">{s.heading}</h3>
              <ul className="hp-side__list">
                {s.items.map((it) => (
                  <li key={it.key}>
                    {it.href ? (
                      <a href={it.href} aria-current={it.current ? 'page' : undefined}>{it.text}</a>
                    ) : (
                      <button type="button" onClick={it.onOpen} aria-current={it.current ? 'true' : undefined}>{it.text}</button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
    </aside>
  );
}

/** The right sidebar's tabs, inside one page: an ARIA tablist with arrow keys, Home and End. The panel the tab shows
 *  takes `id={tabPanelId(key)}`, `role="tabpanel"` and `aria-labelledby={tabId(key)}`. */
export const tabId = (key: string) => `hp-tab-${key}`;
export const tabPanelId = (key: string) => `hp-tabpanel-${key}`;
export function SideTabs({ tabs, current, onSelect, label = "The thread's panels" }: {
  tabs: { key: string; text: string }[]; current: string; onSelect: (key: string) => void; label?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (e: KeyboardEvent, i: number) => {
    const n = tabs.length;
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    onSelect(tabs[to].key);
    refs.current[to]?.focus();
  };
  return (
    <div className="hp-tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button key={t.key} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={tabId(t.key)}
          aria-selected={t.key === current} aria-controls={tabPanelId(t.key)} tabIndex={t.key === current ? 0 : -1}
          onClick={() => onSelect(t.key)} onKeyDown={(e) => move(e, i)}>
          {t.text}
        </button>
      ))}
    </div>
  );
}

/** A verb-object button (*Archive this thread*) with its busy (*Archiving the thread…*) and done (*Archived*) words.
 *  `onAct` resolves to `{ ok, message }` (or throws); the outcome is said in the status line under the button. */
export function ActButton({ label, busy, done, onAct, kind }: {
  label: string; busy: string; done: string; kind?: 'quiet' | 'danger';
  onAct: () => Promise<{ ok: boolean; message?: string } | void>;
}) {
  const [phase, setPhase] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const [said, setSaid] = useState('');
  const run = async () => {
    setPhase('busy'); setSaid('');
    let res: { ok: boolean; message?: string };
    try { res = (await onAct()) ?? { ok: true }; } catch (e) { res = { ok: false, message: (e as Error)?.message || 'It did not answer.' }; }
    setPhase(res.ok ? 'done' : 'failed');
    setSaid(res.message || (res.ok ? `${done}.` : 'It did not work.'));
  };
  return (
    <span className="hp-act">
      <button type="button" className={`hp-btn${kind ? ` hp-btn--${kind}` : ''}${phase === 'done' ? ' is-done' : ''}`}
        aria-busy={phase === 'busy' || undefined} disabled={phase === 'busy' || phase === 'done'} onClick={run}>
        {phase === 'busy' ? busy : phase === 'done' ? done : label}
      </button>
      <span className={`hp-act__said${phase === 'failed' ? ' is-bad' : ''}`} role="status" aria-live="polite">{said}</span>
    </span>
  );
}

export function EmptyState({ what, next }: { what: string; next?: ReactNode }) {
  return <div className="hp-state hp-state--empty"><p className="hp-state__what">{what}</p>{next && <p className="hp-state__how">{next}</p>}</div>;
}

export function LoadingState({ what }: { what: string }) {
  return (
    <div className="hp-state hp-state--loading" role="status" aria-live="polite">
      <span className="hp-ember" aria-hidden="true" /><p className="hp-state__what">{what}</p>
    </div>
  );
}

/** What happened, why, and how to go on. */
export function ErrorState({ what, why, how }: { what: string; why: string; how?: ReactNode }) {
  return (
    <div className="hp-state hp-state--error" role="alert">
      <p className="hp-state__what"><StatusChip state="failed" /> {what}</p>
      <p className="hp-state__why">{why}</p>
      {how && <p className="hp-state__how">{how}</p>}
    </div>
  );
}
