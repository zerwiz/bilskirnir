// act.mjs — one errand on the screen: look, take ONE step, look again. Every step passes the walls, is shown before
// it is done, and stops at once. A risky step waits for the person's own yes; one yes covers one step, and the next risky step asks again.
//
// The platform adds: perform(action, frame, signal) and userMoved() → true when the person took the pointer.
import { riskOf } from './actions.mjs';
import { ask } from './model.mjs';

export const MAX_STEPS = 8;

export async function runErrand(session, errand, signal) {
  const { platform } = session;
  const out = (answer, extra = {}) => ({ ok: true, answer, steps: errand.history.length, ...extra });
  const no = (refused, answer) => ({ ok: false, refused, answer, steps: errand.history.length });
  while (errand.history.length < MAX_STEPS) {
    if (signal.aborted) return no('stopped', 'Stopped.');
    let step = errand.pending;
    if (!step) {
      const seen = await session.see(signal);
      if (seen.refused) return no(seen.refused, seen.answer);
      const reply = await ask(session.roads, { question: errand.goal, context: seen.context, frame: seen.frame, act: true, history: errand.history },
        { fetchImpl: session.fetchImpl, signal, sessionId: session.sessionId });
      if (signal.aborted) return no('stopped', 'Stopped.');
      if (reply.done || !reply.action) return out(reply.answer || 'Done.', { done: !!reply.done });
      step = { action: reply.action, frame: seen.frame, window: seen.context.active, say: reply.answer };
    }
    const risk = riskOf(step.action, { goal: errand.goal, active: step.window });
    if (risk === 'signin') return no('signin', 'That would sign you in, so it is yours to do.');
    if (risk && !errand.approved) {
      errand.pending = step;
      await platform.draw(marksFor(step.action, `waiting for your yes: ${risk}`), step.frame);
      return out(`That step would ${RISK_WORDS[risk] || risk}: ${describe(step.action)}. Shall I?`, { ask: risk });
    }
    errand.pending = null;
    if (risk) errand.approved = false;   // his yes is spent on this one step; the next risky one asks again
    await platform.draw(marksFor(step.action, describe(step.action)), step.frame);
    await session.pause(session.showMs, signal);
    // what she saw may be gone: walls again, the same window still in front, and the person not at the pointer
    const now = await session.guard();
    if (!now.verdict.ok) return no(now.verdict.kind, now.verdict.reason);
    if (await platform.userMoved()) return no('taken-over', 'You moved the pointer, so I stopped.');
    if (signal.aborted) return no('stopped', 'Stopped.');
    if ((now.context.active?.app || '') !== (step.window?.app || '')) {
      errand.history.push({ do: 'skipped', why: 'the window changed' });
      continue;
    }
    await platform.clear();
    await platform.perform(step.action, step.frame, signal);
    errand.history.push(step.action);
    session.log({ what: `did ${step.action.do}`, where: step.window?.app || '', why: errand.goal, risk, label: step.action.label });
    await session.pause(session.settleMs, signal);
  }
  return out('I have taken as many steps as one request allows; say go on if you want more.');
}

const RISK_WORDS = { send: 'send something', delete: 'delete something', pay: 'spend money', outside: 'reach outside the house', shell: 'run something in a terminal' };

export function describe(a) {
  if (a.do === 'click') return a.label || 'a click';
  if (a.do === 'type') return `type “${a.text.slice(0, 40)}”`;
  if (a.do === 'key') return a.label || `press ${a.keys}`;
  if (a.do === 'launch') return a.label || `start ${a.app}`;
  if (a.do === 'focus') return a.label || `bring “${a.title}” forward`;
  if (a.do === 'url') return a.label || `open ${a.url.slice(0, 60)}`;
  if (a.do === 'open') return a.label || `open ${a.path.split('/').pop()}`;
  return `scroll ${a.dy > 0 ? 'down' : 'up'}`;
}

export function marksFor(action, label) {
  if (action.do === 'click') return [{ type: 'box', x1: Math.max(0, action.x - 14), y1: Math.max(0, action.y - 20), x2: Math.min(1000, action.x + 14), y2: Math.min(1000, action.y + 20), label }];
  return [{ type: 'label', x: action.do === 'scroll' ? action.x : 420, y: action.do === 'scroll' ? action.y : 60, text: label }];
}
