/**
 * AI inside an artifact (plan 452 step 5): the page asks a question, the hall puts it to the person's own agent engine
 * (the house's model road) and gives back the text. The artifact never holds a key and the frame cannot reach the
 * engine: only the page that holds the frame asks, with that person's session.
 */
import { engineFor, primaryBotId } from './engine.js';
import { db } from './db.js';

const MAX_PROMPT = 8000;

export class AskError extends Error { constructor(message: string, readonly status = 502) { super(message); } }

function botFor(userId: string): string {
  const p = primaryBotId();
  if (p) {
    const r = db.prepare('SELECT id FROM bots WHERE id=? AND user_id=?').get(p, userId) as { id: string } | undefined;
    if (r) return r.id;
  }
  const r = db.prepare("SELECT id FROM bots WHERE user_id=? AND COALESCE(kind,'')<>'room' ORDER BY created_at LIMIT 1").get(userId) as { id: string } | undefined;
  if (!r) throw new AskError('There is no agent to ask yet. Make one in the app first.', 409);
  return r.id;
}

export async function ask(userId: string, prompt: string): Promise<string> {
  const text = String(prompt ?? '').trim();
  if (!text) throw new AskError('Ask something.', 400);
  if (text.length > MAX_PROMPT) throw new AskError(`A question may hold up to ${MAX_PROMPT} characters.`, 413);
  let url = process.env.BILSKIRNIR_ASK_URL ?? '';
  let key = process.env.BILSKIRNIR_ASK_KEY ?? '';
  if (!url) {
    try { const e = await engineFor(botFor(userId)); url = e.url; key = e.key; }
    catch (e: any) { throw new AskError(e instanceof AskError ? e.message : `The house's model road is not open for this agent: ${e?.message ?? e}`, e instanceof AskError ? e.status : 503); }
  }
  const res = await fetch(`${url}/v1/responses`, {
    method: 'POST',
    signal: AbortSignal.timeout(90_000),
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model: 'hermes-agent', input: text, instructions: 'You answer a small app that asks you a question. Reply in plain text, briefly, with no preamble.', stream: false, store: false }),
  }).catch((e) => { throw new AskError(`The model road did not answer: ${e?.message ?? e}`, 503); });
  if (!res.ok) throw new AskError(`The model road answered ${res.status}.`, 502);
  const j: any = await res.json().catch(() => null);
  const out = typeof j?.output_text === 'string' ? j.output_text
    : (Array.isArray(j?.output) ? j.output.flatMap((o: any) => (o?.content ?? []).map((c: any) => (typeof c?.text === 'string' ? c.text : ''))).join('') : '');
  if (!out.trim()) throw new AskError('The model road answered with nothing.', 502);
  return out.trim();
}
