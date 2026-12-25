/**
 * AI inside an artifact (plan 452 step 5): the page asks a question, the hall puts it to the person's own agent engine
 * (the house's model road) and gives back the text. The artifact never holds a key and the frame cannot reach the
 * engine: only the page that holds the frame asks, with that person's session.
 */
import { engineFor, engineKind, mcpToken, primaryBotId } from './engine.js';
import { db } from './db.js';
import { env } from './env.js';
import { piChoiceFor, thinkingFor } from './agent/pi-turn.js';
import { piSession, stopPi, writePiHome, type PiEvent } from './pi-engine.js';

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

/** A question's pi lives in its own generation, apart from the chat's: no tools, and nothing it hears lands in the chat's memory. */
const ASK_GENERATION_BASE = 1_000_000_000;
const ASK_INSTRUCTIONS = 'You answer a small app that asks you a question. Reply in plain text, briefly, with no preamble.';

/** Ask a pi-engine agent (plan 452 step 5 on pi): one `pi --mode rpc` for the question, stopped when it is answered. */
const askQueue = new Map<string, Promise<unknown>>();
/** One question at a time per agent: two pages asking together would share the one pi and the second would find it busy. */
function askPi(botId: string, text: string): Promise<string> {
  const run = (askQueue.get(botId) ?? Promise.resolve()).catch(() => {}).then(() => askPiNow(botId, text));
  askQueue.set(botId, run);
  return run.finally(() => { if (askQueue.get(botId) === run) askQueue.delete(botId); });
}

async function askPiNow(botId: string, text: string): Promise<string> {
  const bot = db.prepare('SELECT * FROM bots WHERE id=?').get(botId) as any;
  const generation = ASK_GENERATION_BASE + Number(bot?.generation ?? 0);
  const { agentDir, cwd } = writePiHome(botId, { url: `${env.mcpBaseUrl}/mcp/${botId}`, token: mcpToken(botId) });
  const s = await piSession({ botId, generation, agentDir, cwd, tools: [], prompt: ASK_INSTRUCTIONS, choice: piChoiceFor(bot), thinking: thinkingFor(bot) })
    .catch((e) => { throw new AskError(`The house's model road is not open for this agent: ${e?.message ?? e}`, 503); });
  s.busy = true;
  try {
    return await new Promise<string>((resolve, reject) => {
      let answer = '';
      let failure: string | null = null;
      const timer = setTimeout(() => finish(new AskError('The model road did not answer in time.', 503)), 90_000);
      const finish = (e?: Error) => { clearTimeout(timer); off(); if (e) reject(e); else resolve(answer.trim()); };
      const off = s.on((ev: PiEvent) => {
        if (ev.type === 'message_end' && ev.message?.role === 'assistant') {
          failure = ev.message.stopReason === 'error' ? String(ev.message.errorMessage || 'the model answered with an error') : null;
          const parts = Array.isArray(ev.message.content) ? ev.message.content.filter((c: any) => c?.type === 'text').map((c: any) => String(c.text ?? '')).join('') : '';
          if (parts) answer = parts;
        } else if (ev.type === 'agent_settled') finish(failure ? new AskError(`The model road failed: ${failure}`, 502) : undefined);
        else if (ev.type === 'bilskirnir_exit') finish(new AskError(`The model road stopped: ${ev.message}`, 503));
      });
      s.send({ type: 'prompt', message: text }).catch((e) => finish(new AskError(`The model road did not take the question: ${e?.message ?? e}`, 503)));
    });
  } finally {
    s.busy = false;
    await stopPi(botId, generation, 'answered').catch(() => {});
    // a question is its own conversation: the next one must not resume this one's session
    db.prepare('DELETE FROM pi_sessions WHERE bot_id=? AND generation=?').run(botId, generation);
  }
}

export async function ask(userId: string, prompt: string): Promise<string> {
  const text = String(prompt ?? '').trim();
  if (!text) throw new AskError('Ask something.', 400);
  if (text.length > MAX_PROMPT) throw new AskError(`A question may hold up to ${MAX_PROMPT} characters.`, 413);
  let url = process.env.BILSKIRNIR_ASK_URL ?? '';
  let key = process.env.BILSKIRNIR_ASK_KEY ?? '';
  if (!url) {
    const botId = botFor(userId);
    if (engineKind(botId) === 'pi') {
      const out = await askPi(botId, text);
      if (!out) throw new AskError('The model road answered with nothing.', 502);
      return out;
    }
    try { const e = await engineFor(botId); url = e.url; key = e.key; }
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
