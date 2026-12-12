import { door, lastLine, parseToon, run } from '../lib/ymir.js';
import type { Catalogue, CatalogueProvider } from '../types.js';

export type { Catalogue };

/**
 * The models pi may run (plan 259 §15.7): the house's one catalogue, `bin/model/catalog.sh`, which lists what pi on
 * this machine serves. A model the catalogue does not list is refused. A provider is added to pi (`pi auth`, its
 * provider settings) and so to the catalogue; the hall needs no change.
 *
 * The answer is kept for five minutes; when a refresh fails, the last answer is served as `cached` with its age, and
 * with none it is `down` (naming the road). Without the door at all it is `not set`.
 */

const FRESH_MS = 5 * 60_000;
let last: { at: number; providers: CatalogueProvider[] } | null = null;
let reading: Promise<Catalogue> | null = null;

/** A provider of the house's own hardware: a llama.cpp or llama-swap rail. */
const isLocal = (id: string) => /^(llama|llamacpp|ollama|lmstudio|local)/i.test(id);

async function read(): Promise<Catalogue> {
  const script = door('bin', 'model', 'catalog.sh');
  if (!script) return { state: 'not set', at: null, providers: [], why: 'The model catalogue (bin/model/catalog.sh) is not on this machine.' };
  const r = await run('bash', [script], 60_000);
  const rows = r.code === 0 ? parseToon(r.out).tables.catalog ?? [] : [];
  if (!rows.length) {
    const why = `The model catalogue did not answer: ${r.timedOut ? 'it took longer than a minute' : lastLine(r.err) || lastLine(r.out) || `exit ${r.code}`}`;
    return last ? { state: 'cached', at: last.at, providers: last.providers, why } : { state: 'down', at: null, providers: [], why };
  }
  const by = new Map<string, CatalogueProvider>();
  for (const row of rows) {
    if (!row.provider || !row.model) continue;
    let p = by.get(row.provider);
    if (!p) { p = { id: row.provider, local: isLocal(row.provider), models: [] }; by.set(row.provider, p); }
    p.models.push({ id: row.model, context: row.context ?? '', maxOut: row.max_out ?? '' });
  }
  last = { at: Date.now(), providers: [...by.values()] };
  return { state: 'live', at: last.at, providers: last.providers, why: null };
}

/** The catalogue, read again when older than five minutes (or when `fresh` is asked). */
export function catalogue(fresh = false): Promise<Catalogue> {
  if (!fresh && last && Date.now() - last.at < FRESH_MS) return Promise.resolve({ state: 'live', at: last.at, providers: last.providers, why: null });
  if (!reading) reading = read().finally(() => { reading = null; });
  return reading;
}

/** "provider/model" split at the first slash (a model id may hold slashes of its own). */
export function splitModel(s: string): { provider: string; model: string } | null {
  const i = s.indexOf('/');
  if (i <= 0 || i === s.length - 1) return null;
  return { provider: s.slice(0, i), model: s.slice(i + 1) };
}

/** Null when the catalogue lists the pair; otherwise why it is refused, in words. */
export async function refusal(provider: string, model: string): Promise<string | null> {
  const c = await catalogue();
  if (c.state === 'not set' || c.state === 'down') return `${provider}/${model} cannot be checked: ${c.why}`;
  const p = c.providers.find((x) => x.id === provider);
  if (!p) return `The model catalogue has no provider "${provider}". Add it to pi (pi auth, its provider settings) first.`;
  if (!p.models.some((m) => m.id === model)) return `The model catalogue does not list ${provider}/${model}.`;
  return null;
}
