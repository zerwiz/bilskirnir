import { useCallback, useEffect, useState } from 'react';
import type { Bot, HermesCapabilities, HermesMcpServer } from '@shared/types';
import { configApi } from '../lib/configApi';

const STATUS: Record<HermesMcpServer['status'], string> = {
  connected: 'connected', failing: 'failing', off: 'off', 'not-running': 'not running', unknown: 'not reported',
};

/**
 * "What it can use" (plan 421 part 4b): the MCP servers, toolsets and skills of this bot's own Hermes, read-only, beside
 * the engine panel. Read from its Hermes home, and from its gateway when that is up. No address, key or env value is
 * ever sent here. Switching a server or a skill per bot comes later.
 */
export function EngineCapabilities({ bot }: { bot: Bot }) {
  const [caps, setCaps] = useState<HermesCapabilities | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ok' | 'unavailable'>('loading');
  const [allSkills, setAllSkills] = useState(false);
  const botId = bot.id;

  const load = useCallback(() => {
    let alive = true;
    setPhase('loading');
    configApi.capabilities(botId)
      .then((r) => { if (alive) { setCaps(r.capabilities); setPhase('ok'); } })
      .catch(() => { if (alive) setPhase('unavailable'); });
    return () => { alive = false; };
  }, [botId]);
  useEffect(() => { setAllSkills(false); return load(); }, [load]);

  if (phase !== 'ok' || !caps) {
    return (
      <div className="panel-card">
        <div className="panel-empty engine__empty">
          {phase === 'loading' ? 'Reading…' : (<><span>Its capabilities could not be read</span><button type="button" className="link-btn link-btn--small" onClick={() => load()}>Try again</button></>)}
        </div>
      </div>
    );
  }
  if (caps.engine !== 'hermes') {
    return <div className="panel-card"><div className="panel-empty">{caps.engine === 'pi' ? `${bot.name} runs on pi; its tools are pi’s own.` : 'This room has no agent behind it.'}</div></div>;
  }
  if (!caps.found) return <div className="panel-card"><div className="panel-empty">{bot.name}’s Hermes settings are not written yet.</div></div>;

  const onToolsets = caps.toolsets.filter((t) => t.enabled);
  const offToolsets = caps.toolsets.length - onToolsets.length;
  const onSkills = caps.skills.filter((s) => s.enabled);
  const shownSkills = allSkills ? caps.skills : caps.skills.slice(0, 12);

  return (
    <div className="panel-card caps">
      <div className="caps__source">
        {caps.running ? 'Read from its running Hermes and its settings.' : 'Read from its Hermes settings; its gateway is not running, so connections are the last known.'}
      </div>
      {caps.notice && <div className="engine__notice" role="status"><span>{caps.notice}</span></div>}

      <div className="caps__head">MCP servers <span>{caps.mcp.filter((m) => m.enabled).length} on</span></div>
      {caps.mcp.length === 0 ? <div className="panel-empty">None set.</div> : (
        <ul className="caps__list" aria-label="MCP servers">
          {caps.mcp.map((m) => (
            <li key={m.name} className="caps__row" title={m.note ?? undefined}>
              <span className={`engine__state is-${m.status === 'connected' ? 'ready' : m.status === 'failing' ? 'error' : 'stopped'}`}><i aria-hidden />{m.name}</span>
              <span className="caps__meta">
                {STATUS[m.status]}{m.tools !== null && m.status !== 'off' ? ` · ${m.tools} tool${m.tools === 1 ? '' : 's'}` : ''}{m.transport === 'program' ? ' · program' : ' · HTTP'}
              </span>
              {m.status === 'failing' && m.note && <span className="caps__why">{m.note}</span>}
            </li>
          ))}
        </ul>
      )}

      <div className="caps__head">Toolsets <span>{onToolsets.length} on{offToolsets ? ` · ${offToolsets} off` : ''}</span></div>
      {onToolsets.length === 0 ? <div className="panel-empty">None on.</div> : (
        <div className="caps__chips" aria-label="Toolsets on">
          {onToolsets.map((t) => <span key={t.name} className="caps__chip">{t.name}{t.tools !== null ? <em>{t.tools}</em> : null}</span>)}
        </div>
      )}

      <div className="caps__head">Skills <span>{onSkills.length} on{caps.skills.length > onSkills.length ? ` · ${caps.skills.length - onSkills.length} off` : ''}</span></div>
      {caps.skills.length === 0 ? <div className="panel-empty">None installed.</div> : (
        <>
          <div className="caps__chips" aria-label="Skills">
            {shownSkills.map((s) => <span key={`${s.category}/${s.name}`} className={`caps__chip${s.enabled ? '' : ' is-off'}`} title={s.category ?? undefined}>{s.name}</span>)}
          </div>
          {caps.skills.length > 12 && (
            <button type="button" className="link-btn link-btn--small caps__more" onClick={() => setAllSkills(!allSkills)}>
              {allSkills ? 'Show fewer' : `Show all ${caps.skills.length}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
