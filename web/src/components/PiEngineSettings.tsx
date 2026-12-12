import { useCallback, useEffect, useState } from 'react';
import type { Bot, Catalogue, EngineInfo } from '@shared/types';
import { configApi } from '../lib/configApi';
import { PickList } from './PickList';

/** "12 min", "1 h 5 min": how long until a moment, in plain words. */
export function inWords(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 1) return 'under a minute';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** How fresh the catalogue is, drawn four ways (plan 259 §15.15): live, cached with its age, down, not set. */
export function CatalogueState({ c }: { c: Catalogue | null }) {
  if (!c) return <div className="engine__held">Reading the model catalogue…</div>;
  if (c.state === 'live') return null;
  const age = c.at ? ` (read ${inWords(Date.now() - c.at)} ago)` : '';
  return (
    <div className={`engine__catalogue is-${c.state.replace(' ', '-')}`} role="status">
      <strong>{c.state === 'cached' ? `Catalogue cached${age}` : c.state === 'down' ? 'Catalogue down' : 'Catalogue not set'}</strong>
      <span>{c.why}</span>
    </div>
  );
}

/**
 * The Engine panel of an agent on pi (plan 259 §15.7): its model, chosen from the house's catalogue (local rails or a
 * hosted provider), and what its open conversation's pi is doing now.
 */
export function PiEngineSettings({ bot, engine, onEngine }: { bot: Bot; engine: EngineInfo; onEngine: (e: EngineInfo) => void }) {
  const [busy, setBusy] = useState<'save' | 'restart' | null>(null);
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [where, setWhere] = useState<'local' | 'online'>('online');
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback((fresh = false) => {
    let alive = true;
    configApi.piCatalogue(fresh).then((r) => {
      if (!alive) return;
      setCat(r.catalogue);
      const [p, ...rest] = (bot.piModel ?? '').split('/');
      const mine = r.catalogue.providers.find((x) => x.id === p);
      if (mine) { setWhere(mine.local ? 'local' : 'online'); setProvider(mine.id); setModel(rest.join('/')); }
    }).catch((e) => { if (alive) setCat({ state: 'down', at: null, providers: [], why: (e as Error).message || 'the hall did not answer' }); });
    return () => { alive = false; };
  }, [bot.id, bot.piModel]);
  useEffect(() => load(), [load]);

  const providers = (cat?.providers ?? []).filter((p) => p.local === (where === 'local'));
  const chosen = provider && model ? `${provider}/${model}` : '';
  const pi = engine.pi;

  const save = async (value: string | null) => {
    if (busy) return;
    setBusy('save'); setNote(null);
    try { onEngine((await configApi.setPiModel(bot.id, value)).engine); }
    catch (e) { setNote(`Couldn’t save the model: ${(e as Error).message}`); }
    finally { setBusy(null); }
  };

  const stopNow = async () => {
    if (busy) return;
    setBusy('restart'); setNote(null);
    try { onEngine((await configApi.restartEngine(bot.id)).engine); }
    catch (e) { setNote(`Couldn’t stop pi: ${(e as Error).message}`); }
    finally { setBusy(null); }
  };

  return (
    <>
      <div className="engine__where" role="radiogroup" aria-label="Where it thinks">
        {(['local', 'online'] as const).map((w) => (
          <button key={w} type="button" role="radio" aria-checked={where === w} className={`engine__where-btn${where === w ? ' is-on' : ''}`}
            onClick={() => {
              if (where === w) return;
              setWhere(w); setNote(null);
              const first = (cat?.providers ?? []).find((p) => p.local === (w === 'local'));
              setProvider(first?.id ?? ''); setModel(first?.models[0]?.id ?? '');
            }}>
            {w === 'local' ? 'Local' : 'Online'}
            <span>{w === 'local' ? 'on this machine or the fleet' : 'a hosted provider'}</span>
          </button>
        ))}
      </div>
      <CatalogueState c={cat} />
      <div className="panel-row panel-row--setting">
        <span>Provider</span>
        <PickList label="Provider" value={provider} placeholder={cat ? 'None in the catalogue' : 'Looking…'}
          options={providers.map((p) => ({ value: p.id, label: p.id, hint: `${p.models.length} models` }))}
          onPick={(id) => { setNote(null); setProvider(id); setModel(providers.find((p) => p.id === id)?.models[0]?.id ?? ''); }} />
      </div>
      <div className="panel-row panel-row--setting">
        <span>Model</span>
        <PickList label="Model" value={model} placeholder="Choose a provider"
          options={(providers.find((p) => p.id === provider)?.models ?? []).map((m) => ({ value: m.id, label: m.id, hint: m.context ? `${m.context} context` : undefined }))}
          onPick={(m) => { setNote(null); setModel(m); }} />
      </div>
      <div className="engine__actions">
        <button type="button" className="btn btn--sm btn--bot" disabled={!chosen || busy === 'save' || chosen === (bot.piModel ?? '')}
          onClick={() => save(chosen)}>{busy === 'save' ? 'Saving…' : 'Use this model'}</button>
        {bot.piModel && (
          <button type="button" className="link-btn link-btn--small" disabled={busy === 'save'} onClick={() => save(null)}>Use pi’s default</button>
        )}
        <span className="engine__now" title={bot.piModel ?? 'pi’s default model'}>Now: {bot.piModel ?? 'pi’s default'}</span>
      </div>
      {note && <div className="voice-error" role="alert">{note}</div>}
      <div className="engine__meta">
        <span className={`engine__state engine__state--wrap is-${engine.status === 'error' ? 'error' : pi?.running ? 'ready' : 'stopped'}`} title={engine.version ? `pi ${engine.version}` : undefined}>
          <i aria-hidden />
          {engine.status === 'error' ? 'pi · cannot start'
            : pi?.running ? `pi · running${pi.rssMb !== null ? ` · ${pi.rssMb} MB` : ''}${pi.stopsAt ? ` · quiet stop in ${inWords(pi.stopsAt - Date.now())}` : ' · working'}`
            : `pi · idle, starts with the next message${pi?.lastStop ? ` (stopped: ${pi.lastStop.reason})` : ''}`}
        </span>
        {pi?.running && (
          <button type="button" className="link-btn link-btn--small" onClick={stopNow} disabled={busy === 'restart'}>{busy === 'restart' ? 'Stopping…' : 'Stop pi now'}</button>
        )}
      </div>
      {engine.status === 'error' && engine.error && <div className="engine__error">{engine.error}</div>}
    </>
  );
}
