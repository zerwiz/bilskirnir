/**
 * Send a figure out by name (plan 396 rank 3, plan 352 steps 1 to 3). The roster is Ymir's door
 * (`bin/agents/figures.sh --json`), and the worker is started by the one spawn road (`bin/agents/eindri-start.sh`),
 * never by the hall itself. Every start waits for the user's tap on an approval card.
 */
import { door, lastLine, parseToon, run } from './lib/ymir.js';

export interface Figure { figure: string; name: string; descriptor: string; roles: string[]; crafts: string[]; description: string; model: string; harness: string }
export interface Roster { figures: Figure[]; projects: { id: string; name: string }[]; models: string[] }
export interface Order { figure: string; task: string; project?: string; model?: string }

/** Something the user can put right; the message is shown to them. */
export class OrderError extends Error {}

export async function roster(): Promise<Roster> {
  const script = door('bin', 'agents', 'figures.sh');
  if (!script) throw new OrderError('The roster door (bin/agents/figures.sh) is not in this machine’s Ymir runtime yet.');
  const r = await run('bash', [script, '--json']);
  if (r.code !== 0) throw new OrderError(lastLine(r.err) || `the roster door exited ${r.code}`);
  const j = JSON.parse(r.out);
  if (!Array.isArray(j?.figures)) throw new OrderError('the roster door answered with no figures');
  return { figures: j.figures, projects: Array.isArray(j.projects) ? j.projects : [], models: await models() };
}

/** Every model this machine can serve, as `provider/model`, from Ymir's one catalogue door
 * (`bin/model/catalog.sh`). No door, or a door that fails, means no choice beyond the figure's own. */
export async function models(): Promise<string[]> {
  const script = door('bin', 'model', 'catalog.sh');
  if (!script) return [];
  const r = await run('bash', [script]);
  if (r.code !== 0) return [];
  const rows = parseToon(r.out).tables.catalog ?? [];
  return [...new Set(rows.filter((m) => m.provider && m.model).map((m) => `${m.provider}/${m.model}`))];
}

/** The order, checked against the roster: only a figure and a project the house names are ever passed on. */
export async function checkOrder(o: Order): Promise<{ figure: Figure; task: string; project: string; model: string }> {
  const r = await roster();
  const wanted = String(o?.figure ?? '').trim().toLowerCase();
  const figure = r.figures.find((f) => f.figure.toLowerCase() === wanted || f.name.toLowerCase() === wanted);
  if (!figure) throw new OrderError(`No figure called “${String(o?.figure ?? '').slice(0, 40)}” is on the roster.`);
  const task = String(o.task ?? '').trim();
  if (!task) throw new OrderError('Say what the figure is to do.');
  if (task.length > 4000) throw new OrderError('The task is longer than 4000 characters.');
  // the spawn road reads a leading dash as a flag
  if (task.startsWith('-')) throw new OrderError('A task cannot begin with a dash.');
  const project = String(o.project ?? '').trim();
  if (project && !r.projects.some((p) => p.id === project)) throw new OrderError(`No project “${project.slice(0, 40)}” is in the registry.`);
  // empty: the figure's own model; otherwise only a model the catalogue lists is ever passed on
  const model = String(o.model ?? '').trim();
  if (model && !r.models.includes(model)) throw new OrderError(`No model “${model.slice(0, 60)}” is in this machine’s catalogue.`);
  return { figure, task, project, model };
}

export interface Sent { ok: boolean; record: string }

/** Start the worker on the one road and answer with the road's own record. */
export async function spawnFigure(o: { figure: Figure; task: string; project: string; model?: string }): Promise<Sent> {
  const script = door('bin', 'agents', 'eindri-start.sh');
  if (!script) return { ok: false, record: 'the spawn road (bin/agents/eindri-start.sh) is not on this machine' };
  const r = await run('bash', [script, o.task, '--role', o.figure.figure, ...(o.project ? ['--project', o.project] : []),
    // a chosen model runs on pi, which serves every provider in the catalogue
    ...(o.model ? ['--model', o.model, '--kind', 'pi'] : [])], 180_000);
  const record = [r.out.trim(), r.code === 0 ? '' : r.err.trim()].filter(Boolean).join('\n').slice(-2000);
  if (r.timedOut) return { ok: false, record: `${record}\nthe spawn road did not answer within 180 s; look at The house before sending again` };
  return { ok: r.code === 0, record: record || `the spawn road exited ${r.code}` };
}

/** What the approval card says. `once`: a start is asked every time, never allowed for good. */
export const sendOutCard = (o: { figure: Figure; project: string; model?: string }) => ({
  key: 'send_out', once: true, title: `send ${o.figure.name} out${o.project ? ` on ${o.project}` : ''}${o.model ? ` with ${o.model}` : ''}`,
});
