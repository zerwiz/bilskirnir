import { useCallback, useEffect, useRef, useState } from 'react';
import type { Bot, EngineInfo, EngineProvider } from '@shared/types';
import { configApi, type ModelsView } from '../lib/configApi';
import { useStore } from '../store';
import { Icon } from './Icon';
import { PickList } from './PickList';

const STATUS: Record<EngineInfo['status'], string> = { ready: 'ready', starting: 'starting', stopped: 'stopped', error: 'error' };

/** Connected providers first; otherwise the server's order. */
function sortProviders(list: EngineProvider[]): EngineProvider[] {
  return [...list].sort((a, b) => Number(b.connected) - Number(a.connected));
}

/**
 * "Engine" section of the details panel: which provider and model run this bot's agent, signing in to
 * a subscription, and the agent's status. Every call fails soft: if the engine endpoints are missing or
 * down, the section says so and the rest of the panel is unaffected.
 */
/** The catalog's providers of one kind: local (this machine or the fleet's rails) or online, those with a usable model first. */
function catProviders(v: ModelsView | null, where: 'local' | 'online') {
  // "local" is the house's own hardware: this machine's rail and the fleet's rails (tailnet, loopback, a LAN name)
  const own = (p: { local?: boolean; baseUrl: string }) => !!p.local || /\/\/(127\.0\.0\.1|localhost|[^/]*\.ts\.net|[^/.]+)(:\d+)?\//.test(p.baseUrl);
  return (v?.providers ?? []).filter((p) => own(p) === (where === 'local'))
    .sort((a, b) => Number(b.models.some((m) => m.allowed)) - Number(a.models.some((m) => m.allowed)));
}

const norm = (u?: string | null) => (u ?? '').replace(/\/+$/, '').toLowerCase();

/** The catalog's provider for a model the bot's Hermes config names: by its address, else by its provider's name. */
function hermesProvider(v: ModelsView | null, h: { provider: string | null; baseUrl: string | null } | null | undefined) {
  if (!v || !h) return null;
  return v.providers.find((p) => !!h.baseUrl && norm(p.baseUrl) === norm(h.baseUrl))
    ?? v.providers.find((p) => !!h.provider && h.provider !== 'custom' && p.id === h.provider) ?? null;
}

/** Words for where a Hermes model runs: the catalog's name for it, else Hermes' own provider name, else the host. */
function providerWords(v: ModelsView | null, h: { provider: string | null; baseUrl: string | null }): string {
  const p = hermesProvider(v, h);
  if (p) return p.name;
  if (h.provider && h.provider !== 'custom') return h.provider;
  try { return h.baseUrl ? new URL(h.baseUrl).host : 'its own provider'; } catch { return 'its own provider'; }
}

export function EngineSettings({ bot }: { bot: Bot }) {
  const viewerOpen = useStore((s) => s.viewerOpen);
  const set = useStore((s) => s.set);
  const [engine, setEngine] = useState<EngineInfo | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ok' | 'unavailable'>('loading');
  const [provider, setProvider] = useState('');
  const [, setModel] = useState('');   // kept in step with the engine; the chooser below edits the catalog choice
  const [busy, setBusy] = useState<'save' | 'signin' | 'restart' | 'screen' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const dirty = useRef(false);
  const botId = bot.id;
  // The house's catalog (plan 275, 2026-11-13): every provider found on this machine, local or online, each with
  // its whole model list — chosen from dropdowns, never typed. Saving writes the choice into the agent's Hermes home.
  const [catalog, setCatalog] = useState<ModelsView | null>(null);
  const [where, setWhere] = useState<'local' | 'online'>('local');
  const [catProvider, setCatProvider] = useState('');
  const [catModel, setCatModel] = useState('');
  // the person has chosen something in this panel: the bot's Hermes settings no longer move the choosers
  const picked = useRef(false);
  // plan 275 wave 1: the model Hermes falls back to when this one fails (a local model, so an outage is never an error)
  const [fallback, setFallbackState] = useState<string>('');
  const [fbBusy, setFbBusy] = useState(false);
  useEffect(() => {
    configApi.fallback(botId).then((r) => setFallbackState(r.fallback ? `${r.fallback.baseUrl}::${r.fallback.model}` : '')).catch(() => {});
  }, [botId]);
  useEffect(() => {
    let alive = true;
    configApi.models().then((v) => {
      if (!alive) return;
      setCatalog(v);
      const mine = v.providers.find((p) => p.id === bot.provider) ?? v.providers.find((p) => p.models.some((m) => m.id === bot.model));
      if (mine) { setWhere(catProviders(v, 'local').some((p) => p.id === mine.id) ? 'local' : 'online'); setCatProvider(mine.id); setCatModel(bot.model ?? ''); }
    }).catch(() => {});
    return () => { alive = false; };
  }, [botId]);

  const apply = useCallback((e: EngineInfo, keepDraft = false) => {
    setEngine(e); setPhase('ok');
    if (!keepDraft || !dirty.current) { dirty.current = false; setProvider(e.provider ?? ''); setModel(e.model ?? ''); }
    // Keep the bot's model label in step without waiting for the server's `bot` event.
    useStore.setState((s) => ({ bots: s.bots.map((b) => (b.id === e.botId && (b.model !== e.model || b.provider !== e.provider) ? { ...b, model: e.model, provider: e.provider } : b)) }));
  }, []);

  /** Quiet refreshes keep what is on screen if the call fails. */
  const load = useCallback((quiet = false) => {
    let alive = true;
    if (!quiet) setPhase('loading');
    configApi.engine(botId)
      .then((r) => { if (alive && r?.engine) apply(r.engine, quiet); else if (alive && !quiet) setPhase('unavailable'); })
      .catch(() => { if (alive && !quiet) setPhase('unavailable'); });
    return () => { alive = false; };
  }, [botId, apply]);

  useEffect(() => { dirty.current = false; picked.current = false; setEngine(null); setNote(null); setSigningIn(false); return load(); }, [load]);

  // plan 421 part 4: a bot the hall has no choice recorded for still runs on what its own Hermes config says. The
  // choosers start there, so the panel never reads "None found" while the bot runs on a provider the catalog lists.
  const hermes = engine?.hermes ?? null;
  useEffect(() => {
    if (!catalog || picked.current || catProvider) return;
    const mine = hermesProvider(catalog, hermes);
    if (mine) {
      setWhere(catProviders(catalog, 'local').some((p) => p.id === mine.id) ? 'local' : 'online');
      setCatProvider(mine.id);
      setCatModel(mine.models.some((m) => m.id === hermes?.model) ? hermes!.model! : mine.models.find((m) => m.allowed)?.id ?? '');
      return;
    }
    // one tab empty, the other not: show the one that has providers
    if (!catProviders(catalog, where).length) {
      const other = where === 'local' ? 'online' : 'local';
      if (catProviders(catalog, other).length) setWhere(other);
    }
  }, [catalog, hermes?.model, hermes?.baseUrl, hermes?.provider, catProvider, where]);

  // The agent takes a moment to come up after a change or a restart.
  const starting = engine?.status === 'starting';
  useEffect(() => {
    if (!starting) return;
    const t = setInterval(() => load(true), 3000);
    return () => clearInterval(t);
  }, [starting, load]);

  // Signing in happens on the bot's computer. Check while that view is open, and once more when it closes.
  useEffect(() => {
    if (!signingIn) return;
    if (!viewerOpen) { setSigningIn(false); load(true); return; }
    const t = setInterval(() => load(true), 5000);
    return () => clearInterval(t);
  }, [signingIn, viewerOpen, load]);

  if (phase !== 'ok' || !engine) {
    return (
      <div className="panel-card">
        <div className="panel-empty engine__empty">
          {phase === 'loading' ? 'Checking…' : (
            <>
              <span>The engine is silent</span>
              <button type="button" className="link-btn link-btn--small" onClick={() => load()}>Try again</button>
            </>
          )}
        </div>
      </div>
    );
  }

  const providers = sortProviders(engine.providers ?? []);
  const selected = providers.find((p) => p.id === provider) ?? null;
  const openSubscriptions = providers.filter((p) => p.kind === 'subscription' && !p.connected);
  const signInTo = selected && selected.kind === 'subscription' && !selected.connected ? selected : null;

  const signIn = async () => {
    if (busy) return;
    setBusy('signin'); setNote(null);
    try {
      await configApi.engineLogin(botId, signInTo?.id);
      // The sign-in runs in a terminal on the bot's screen, so take the person there with the mouse and keyboard.
      set({ viewerOpen: true, viewerMode: 'control', viewerHint: `Finish signing in on ${bot.name}’s computer, then hand back.` });
      setSigningIn(true);
    } catch (e) { setNote(`Couldn’t start sign-in: ${(e as Error).message || 'the engine did not answer'}`); }
    finally { setBusy(null); }
  };

  const restart = async () => {
    if (busy) return;
    setBusy('restart'); setNote(null);
    try { const r = await configApi.restartEngine(botId); apply(r.engine, true); }
    catch (e) { setNote(`Couldn’t restart: ${(e as Error).message || 'the engine did not answer'}`); }
    finally { setBusy(null); }
  };

  const useThisScreen = async () => {
    if (busy) return;
    setBusy('screen'); setNote(null);
    try { const r = await configApi.stopOwnScreen(botId); apply(r.engine, true); }
    catch (e) { setNote(`Couldn’t switch screens: ${(e as Error).message || 'the engine did not answer'}`); }
    finally { setBusy(null); }
  };

  return (
    <div className="panel-card engine">
      <div className="engine__where" role="radiogroup" aria-label="Where it thinks">
        {(['local', 'online'] as const).map((w) => (
          <button key={w} type="button" role="radio" aria-checked={where === w} className={`engine__where-btn${where === w ? ' is-on' : ''}`}
            onClick={() => {
              if (where === w) return;
              picked.current = true;
              setWhere(w); setNote(null);
              const first = catProviders(catalog, w)[0];
              setCatProvider(first?.id ?? ''); setCatModel(first?.models.find((m) => m.allowed)?.id ?? '');
            }}>
            {w === 'local' ? 'Local' : 'Online'}
            <span>{catalog && !catProviders(catalog, w).length ? 'none found' : w === 'local' ? 'on this machine or the fleet' : 'a hosted provider'}</span>
          </button>
        ))}
      </div>
      <div className="panel-row panel-row--setting">
        <span>Provider</span>
        <PickList label="Provider" value={catProvider} placeholder={!catalog ? 'Looking…' : catProviders(catalog, where).length ? 'Choose a provider' : 'None found'}
          options={catProviders(catalog, where).map((p) => ({ value: p.id, label: p.name, hint: `${p.models.filter((m) => m.allowed).length} models` }))}
          onPick={(id) => { picked.current = true; setNote(null); setCatProvider(id); setCatModel(catalog?.providers.find((p) => p.id === id)?.models.find((m) => m.allowed)?.id ?? ''); }} />
      </div>
      <div className="panel-row panel-row--setting">
        <span>Model</span>
        <PickList label="Model" value={catModel} placeholder="Choose a provider"
          options={(catalog?.providers.find((p) => p.id === catProvider)?.models ?? []).filter((m) => m.allowed).map((m) => ({ value: m.id, label: m.id }))}
          onPick={(m) => { picked.current = true; setNote(null); setCatModel(m); }} />
      </div>
      <div className="panel-row panel-row--setting">
        <span>If it fails</span>
        <PickList label="Fallback model" value={fallback} placeholder={fbBusy ? 'Saving…' : 'No fallback'} disabled={fbBusy}
          options={[{ value: '', label: 'No fallback' },
            ...catProviders(catalog, 'local').flatMap((p) => p.models.filter((m) => m.allowed).map((m) => ({ value: `${p.baseUrl}::${m.id}`, label: m.id, hint: p.name })))]}
          onPick={async (v) => {
            setFbBusy(true); setNote(null);
            try {
              const [, model] = v.split('::');
              const p = v ? catProviders(catalog, 'local').find((x) => v.startsWith(`${x.baseUrl}::`)) : null;
              await configApi.setFallback(botId, p ? p.id : null, model);
              setFallbackState(v);
            } catch (e) { setNote(`Couldn’t set the fallback: ${(e as Error).message}`); }
            finally { setFbBusy(false); }
          }} />
      </div>
      {(() => {
        const held = (catalog?.providers.find((p) => p.id === catProvider)?.models ?? []).filter((m) => !m.allowed).length;
        return held ? <div className="engine__held">{held} more from this provider are held back by the fleet's allow-list.</div> : null;
      })()}
      <div className="engine__actions">
        <button type="button" className="btn btn--sm btn--bot" disabled={!catModel || busy === 'save' || (catModel === (hermes?.model ?? engine.model ?? '') && catProvider === (hermesProvider(catalog, hermes)?.id ?? bot.provider ?? ''))}
          onClick={async () => {
            if (!catProvider || !catModel || busy) return;
            setBusy('save'); setNote(null);
            try { await configApi.chooseModel(botId, catProvider, catModel); dirty.current = false; picked.current = false; load(true); setNote(null); }
            catch (e) { setNote(`Couldn’t save: ${(e as Error).message || 'the engine did not answer'}`); }
            finally { setBusy(null); }
          }}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
        <span className="engine__now" title={hermes?.model ? `From ${bot.name}’s own Hermes settings` : undefined}>
          Now: {hermes?.model ? `${hermes.model} through ${providerWords(catalog, hermes)}` : (engine.model ?? 'none')}
        </span>
      </div>
      {hermes?.fallback && <div className="engine__held">If it fails, Hermes falls back to {hermes.fallback.model} through {providerWords(catalog, hermes.fallback)}.</div>}
      {engine.notice && <div className="engine__notice" role="status"><span>{engine.notice}</span></div>}
      {(signInTo || openSubscriptions.length > 0) && (
        <button type="button" className="panel-row panel-row--action engine__signin" onClick={signIn} disabled={busy === 'signin'}>
          <Icon name="monitor" size={14} opacity={0.56} />
          {busy === 'signin' ? 'Opening sign-in…' : signInTo ? `Sign in to ${signInTo.name}…` : 'Sign in to a subscription…'}
        </button>
      )}
      {engine.ownScreen && (
        <div className="engine__notice">
          <span>{bot.name} also has a private screen of its own switched on. Desktop work it does there (clicking around apps) will not show on the screen here.</span>
          <button type="button" className="link-btn link-btn--small" onClick={useThisScreen} disabled={busy === 'screen'}>{busy === 'screen' ? 'Switching…' : 'Use this screen'}</button>
        </div>
      )}
      {note && <div className="voice-error" role="alert">{note}</div>}
      <div className="engine__meta">
        <span className={`engine__state is-${engine.status}`} title={engine.version ? `Hermes ${engine.version}` : undefined}>
          <i aria-hidden />
          Hermes · profile {engine.profile} · {STATUS[engine.status] ?? engine.status}
        </span>
        {(engine.status === 'error' || engine.status === 'stopped') && (
          <button type="button" className="link-btn link-btn--small" onClick={restart} disabled={busy === 'restart'}>{busy === 'restart' ? 'Restarting…' : 'Restart agent'}</button>
        )}
      </div>
      {engine.status === 'error' && engine.error && <div className="engine__error">{engine.error}</div>}
    </div>
  );
}
