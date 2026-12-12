import { conversationModel, thinkingOff } from '../conversations.js';
import { refusal } from '../models/catalogue.js';
import { env } from '../env.js';
import { houseSoul, mcpToken } from '../engine.js';
import { piSession, piTools, writePiHome, type PiChoice, type PiEvent, type PiSession, type SpawnSpec } from '../pi-engine.js';
import type { ToolCallBody } from '../types.js';
import { requestApproval } from './loop.js';
import { instructionsFor } from './prompt.js';

/**
 * One turn on the pi engine (plan 259 §15.7): the message goes to the conversation's `pi --mode rpc` as a `prompt`,
 * and pi's event stream is drawn as the chat already draws a Hermes turn — streamed text, the thinking caption, and
 * each tool call as a step.
 */

export interface PiTurnCtx {
  botId: string;
  userId: string;
  bot: any;
  input: string;
  ctrl: AbortController;
  turn: { silent: boolean };
  onText: (piece: string) => void;
  onReasoning: (piece: string) => void;
  /** An assistant message is complete; `full` is its whole text (said at once when nothing was streamed). */
  endMessage: (full: string) => void;
  wroteText: () => boolean;
  caption: (c: string) => void;
  startTool: (name: string, callId: string, args: any) => void;
  endTool: (callId: string, outcome: { status?: ToolCallBody['status']; summary?: string }) => void;
  /** Which model this turn asks for (plan 259 §15.7); null = pi's own default. */
  choice?: PiChoice | null;
}

/** The levels pi knows; the hall's effort names are a subset. */
const LEVELS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

export function thinkingFor(bot: any): string {
  if (thinkingOff(bot.id, bot.generation)) return 'off';
  return LEVELS.has(bot.effort) ? bot.effort : 'medium';
}

/** What a conversation's pi is started with. */
export async function piSpecFor(botId: string, userId: string, bot: any, choice: PiChoice | null): Promise<SpawnSpec> {
  const { agentDir, cwd } = writePiHome(botId, { url: `${env.mcpBaseUrl}/mcp/${botId}`, token: mcpToken(botId) });
  const soul = houseSoul(botId);
  const prompt = [soul, await instructionsFor(userId, botId)].filter((s) => s.trim()).join('\n\n');
  return { botId, generation: bot.generation, agentDir, cwd, tools: piTools(bot.tools), prompt, choice, thinking: thinkingFor(bot) };
}

const textOf = (content: any): string =>
  Array.isArray(content) ? content.filter((c: any) => c?.type === 'text').map((c: any) => String(c.text ?? '')).join('') : typeof content === 'string' ? content : '';

const short = (s: unknown, n = 120) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Bring the running pi onto this turn's model and thinking level. */
async function align(s: PiSession, choice: PiChoice | null, thinking: string, caption: (c: string) => void) {
  if (choice && (s.choice?.provider !== choice.provider || s.choice?.model !== choice.model)) {
    await s.send({ type: 'set_model', provider: choice.provider, modelId: choice.model });
    s.choice = choice;
  }
  if (s.thinking !== thinking) {
    try { await s.send({ type: 'set_thinking_level', level: thinking }); s.thinking = thinking; }
    catch (e: any) { caption(`Thinking stays as it was: ${short(e?.message, 60)}`); }
  }
}

/** An extension asks the user something: a yes/no is the house's approval card; anything else is declined. */
async function answerUi(s: PiSession, ev: PiEvent, c: PiTurnCtx, rowSeq: number | null) {
  if (!['select', 'confirm', 'input', 'editor'].includes(ev.method)) return; // notices and status lines need no answer
  if (ev.method !== 'confirm') { s.write({ type: 'extension_ui_response', id: ev.id, cancelled: true }); return; }
  const title = short(ev.title || 'take the next step', 120);
  const d = await requestApproval({ userId: c.userId, botId: c.botId }, { key: `pi:${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50)}`, title: `pi: ${title}`, once: true },
    ev.message ? { message: String(ev.message) } : {}, rowSeq);
  s.write({ type: 'extension_ui_response', id: ev.id, confirmed: d === 'allow' });
}

/** The model a pi turn asks for: the conversation's own, else the bot's, else pi's default (null). */
export function piChoiceFor(bot: any): PiChoice | null {
  return conversationModel(bot.id, bot.generation)
    ?? (bot.pi_provider && bot.pi_model ? { provider: String(bot.pi_provider), model: String(bot.pi_model) } : null);
}

export async function piTurn(c: PiTurnCtx): Promise<void> {
  const choice = c.choice === undefined ? piChoiceFor(c.bot) : c.choice;
  // the model law: a model the catalogue does not list is refused, before pi is asked
  const no = choice ? await refusal(choice.provider, choice.model) : null;
  if (no) throw new Error(`${no} Choose another model in the Engine panel.`);
  const spec = await piSpecFor(c.botId, c.userId, c.bot, choice);
  if (c.ctrl.signal.aborted) throw new Error('interrupted');
  const s = await piSession(spec);
  s.busy = true;
  try {
    await align(s, spec.choice, spec.thinking, c.caption);
    await new Promise<void>((resolve, reject) => {
      let failure: string | null = null;
      let finished = false;
      const done = (e?: Error) => {
        if (finished) return;
        finished = true;
        off();
        c.ctrl.signal.removeEventListener('abort', onAbort);
        if (e) reject(e); else resolve();
      };
      const onAbort = () => { s.send({ type: 'abort' }, 60_000).catch(() => {}); };
      const off = s.on((ev) => {
        switch (ev.type) {
          case 'message_update': {
            const a = ev.assistantMessageEvent;
            if (a?.type === 'text_delta' && typeof a.delta === 'string') c.onText(a.delta);
            else if (a?.type === 'thinking_delta' && typeof a.delta === 'string') c.onReasoning(a.delta);
            break;
          }
          case 'message_end': {
            const m = ev.message;
            if (m?.role !== 'assistant') break;
            // the last assistant message says how the run ended: a later retry that worked clears an earlier error
            failure = m.stopReason === 'error' ? String(m.errorMessage || 'the model answered with an error') : null;
            c.endMessage(textOf(m.content));
            break;
          }
          case 'tool_execution_start':
            c.startTool(String(ev.toolName ?? ''), String(ev.toolCallId ?? ''), ev.args);
            break;
          case 'tool_execution_end':
            c.endTool(String(ev.toolCallId ?? ''), ev.isError ? { status: 'error', summary: short(textOf(ev.result?.content), 200) || 'Failed' } : { status: 'done' });
            break;
          case 'auto_retry_start':
            c.caption(`Trying again (${ev.attempt} of ${ev.maxAttempts}): ${short(ev.errorMessage, 60)}`);
            break;
          case 'auto_retry_end':
            if (ev.success === false && ev.finalError) failure = String(ev.finalError);
            break;
          case 'compaction_start':
            c.caption('Tidying the conversation so it fits');
            break;
          case 'extension_ui_request':
            void answerUi(s, ev, c, null);
            break;
          case 'agent_settled':
            if (ev.aborted || c.ctrl.signal.aborted) done(new Error('interrupted'));
            else if (failure) done(new Error(failure));
            else done();
            break;
          case 'bilskirnir_exit':
            done(new Error(c.ctrl.signal.aborted ? 'interrupted' : String(ev.message)));
            break;
        }
      });
      c.ctrl.signal.addEventListener('abort', onAbort, { once: true });
      if (c.ctrl.signal.aborted) onAbort();
      s.send({ type: 'prompt', message: c.input })
        .then((d) => { if (d?.disposition === 'handled') done(); })
        .catch((e) => done(e instanceof Error ? e : new Error(String(e))));
    });
  } finally {
    s.busy = false;
    if (!s.exited) s.touch();
  }
}
