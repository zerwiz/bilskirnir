// The right sidebar's Preview tab (plan 259 §15.10, track D item 1): the page the agent's browser hand sees, drawn
// after every step, with its address and the steps it took. The sites he allowed for his signed-in browser are listed
// here, each with a button that takes it back.
import { useEffect, useState } from 'react';
import type { Bot } from '@shared/types';
import { api, type HandsPreview } from '../lib/api';
import { useStore } from '../store';

const ago = (t?: number) => { if (!t) return ''; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`; };
const VERB: Record<string, string> = { open: 'Opened', snapshot: 'Read the elements', click: 'Clicked', fill: 'Filled', type: 'Typed into', press: 'Pressed', scroll: 'Scrolled', back: 'Went back', forward: 'Went forward', reload: 'Reloaded', read: 'Read the text', close: 'Closed the browser',
  list: 'Listed the windows', shot: 'Looked at', focus: 'Focused', paste: 'Pasted into', key: 'Pressed' };

export function PreviewTab({ bot }: { bot: Bot }) {
  const version = useStore((s) => s.handsVersion[bot.id] ?? 0);
  const [p, setP] = useState<HandsPreview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.handsPreview(bot.id).then((x) => { if (live) { setP(x); setFailed(null); } }).catch((e) => {
      const why = (e as Error).message && !/^Failed to fetch$/i.test((e as Error).message) ? (e as Error).message : 'the hall did not answer at /api/hands/preview';
      if (live) setFailed(`The page could not be shown: ${why}.`);
    });
    return () => { live = false; };
  }, [bot.id, version]);

  if (failed) return <div className="preview-tab__state is-down" role="alert">{failed}</div>;
  if (!p) return <div className="preview-tab__state" aria-busy="true">Opening…</div>;
  const held = !!p.desktop?.held;
  const takeBack = async () => {
    try { const r = await api.handsTakeBackDesktop(bot.id); setSaid(r.said); setP({ ...p, desktop: { ...p.desktop, held: false } }); }
    catch (e) { setSaid(`The desktop could not be taken back: ${(e as Error).message}. Try again, or close the agent's turn with Stop.`); }
  };
  const ungrant = async (site: string) => { await api.handsUngrant(bot.id, site); setP({ ...p, signedInOn: p.signedInOn.filter((s) => s !== site) }); };
  return (
    <section className="preview-tab" aria-label={p.kind === 'desktop' ? 'What the desktop hand sees' : 'What the browser sees'}>
      {held && (
        <div className="preview-tab__hold">
          <button type="button" className="btn preview-tab__take-back" onClick={() => void takeBack()}>Take back my desktop</button>
        </div>
      )}
      {said && <div className="preview-tab__said" role="status">{said}</div>}
      {p.state === 'none' && p.desktop?.refused && (
        <div className="preview-tab__state is-not-set" role="status">Desktop control is not set up on this machine: screenctl doctor refuses on this session: {p.desktop.refused}.</div>
      )}
      {p.state === 'none' ? (
        <div className="preview-tab__state">Nothing to show yet. When {bot.name} opens a page in the browser, or drives your desktop after you hand it over, what it sees is drawn here after every step.</div>
      ) : (
        <>
          <div className="preview-tab__bar">
            <span className={`preview-tab__lock${p.signedIn || (p.kind === 'desktop' && held) ? ' is-signed-in' : ''}`}>{p.kind === 'desktop' ? (held ? 'Driving your desktop' : 'Your desktop') : p.signedIn ? 'Signed in' : 'Clean browser'}</span>
            <span className="preview-tab__url" title={p.url}>{p.state === 'closed' ? 'Closed' : p.url}</span>
          </div>
          {p.title && <div className="preview-tab__title">{p.title}</div>}
          {p.shot ? <img className="preview-tab__shot" src={p.shot} alt={p.kind === 'desktop' ? `The window ${p.url} as ${bot.name} sees it` : `The page as ${bot.name} sees it${p.title ? `: ${p.title}` : ''}`} /> : <div className="preview-tab__state">No picture of the page yet.</div>}
          <div className="preview-tab__meta">Drawn {ago(p.at)}</div>
          {p.error && <div className="preview-tab__state is-refused" role="status">The last step failed: {p.error}</div>}
          <ol className="preview-tab__steps" aria-label={p.kind === 'desktop' ? 'The desktop hand\'s steps' : 'The browser\'s steps'}>
            {(p.steps ?? []).slice().reverse().map((s) => (
              <li key={s.n} className={s.ok ? '' : 'is-failed'}>
                <span className="preview-tab__n">{s.n}</span>
                <span className="preview-tab__what">{VERB[s.action] ?? s.action}{s.target ? ` ${s.target}` : ''}{s.ok ? '' : ` — failed${s.said ? `: ${s.said}` : ''}`}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      {p.signedInOn.length > 0 && (
        <div className="preview-tab__grants">
          <div className="preview-tab__grants-head">Your signed-in browser is allowed on</div>
          {p.signedInOn.map((site) => (
            <div key={site} className="preview-tab__grant">
              <span>{site}</span>
              <button type="button" className="btn btn--secondary" onClick={() => void ungrant(site)}>Take back {site}</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
