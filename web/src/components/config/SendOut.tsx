import { useEffect, useState } from 'react';
import { figuresApi, type Roster } from '../../lib/configApi';
import { displayName, useStore } from '../../store';
import { useConfigUI } from '../../configStore';
import { Field } from './ui';

/** Send a figure out by name. Nothing starts here: the order becomes an approval card in an agent's room. */
export function SendOut() {
  const rooms = useStore((s) => s.bots.filter((b) => b.kind !== 'room').length);
  const bots = useStore((s) => s.bots);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [figure, setFigure] = useState('');
  const [project, setProject] = useState('');
  const [model, setModel] = useState('');
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { figuresApi.roster().then(setRoster).catch((e) => setUnavailable(e.message)); }, []);
  const room = bots.find((b) => b.isPrimary) ?? bots.find((b) => b.kind !== 'room');
  const chosen = roster?.figures.find((f) => f.figure === figure);

  const send = async () => {
    if (!room || !figure || !task.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      await figuresApi.send({ botId: room.id, figure, task: task.trim(), project, model });
      setTask('');
      useStore.getState().selectBot(room.id);
      useConfigUI.getState().setView('chat');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  if (!rooms) return null;
  return (
    <section className="nornir-machine">
      <div className="section-label">Send out</div>
      <div className="panel-card">
        {unavailable ? <div className="panel-empty">Nobody can be sent out from here yet: {unavailable}</div> : !roster ? <div className="panel-empty">Reading the roster…</div> : (
          <div className="send-out">
            <Field label="Figure" htmlFor="so-figure" hint={chosen ? [chosen.crafts.join(' · '), chosen.model].filter(Boolean).join(' · ') : undefined}>
              <select id="so-figure" className="text-input" value={figure} onChange={(e) => setFigure(e.target.value)}>
                <option value="">Choose a figure</option>
                {roster.figures.map((f) => <option key={f.figure} value={f.figure}>{f.name}{f.descriptor ? `, ${f.descriptor}` : ''}</option>)}
              </select>
            </Field>
            <Field label="Project" htmlFor="so-project">
              <select id="so-project" className="text-input" value={project} onChange={(e) => setProject(e.target.value)}>
                <option value="">The house’s own repository</option>
                {roster.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Model" htmlFor="so-model" hint={model ? 'Runs on pi with the model chosen here.' : undefined}>
              <select id="so-model" className="text-input" value={model} onChange={(e) => setModel(e.target.value)}>
                <option value="">{chosen?.model ? `The figure’s own (${chosen.model})` : 'The figure’s own'}</option>
                {Object.entries((roster.models ?? []).reduce<Record<string, string[]>>((g, m) => { const p = m.split('/')[0]; (g[p] ??= []).push(m); return g; }, {}))
                  .map(([provider, ms]) => <optgroup key={provider} label={provider}>{ms.map((m) => <option key={m} value={m}>{m.slice(provider.length + 1)}</option>)}</optgroup>)}
              </select>
            </Field>
            <Field label="Task" htmlFor="so-task">
              <textarea id="so-task" className="text-input cfg-textarea" rows={3} maxLength={4000} value={task} onChange={(e) => setTask(e.target.value)} placeholder="e.g. Fix the sign-in page" />
            </Field>
            {error && <div className="cfg-error" role="alert">{error}</div>}
            <button type="button" className="cfg-btn cfg-btn--primary" disabled={!figure || !task.trim() || busy} onClick={send}>
              {busy ? 'Asking…' : `Ask to send ${chosen?.name ?? 'them'}`}
            </button>
            <div className="cfg-field__hint">An approval card appears in {room ? displayName(room) : 'the first agent'}’s room. Nothing starts until you allow it.</div>
          </div>
        )}
      </div>
    </section>
  );
}
