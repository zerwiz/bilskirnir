// session.mjs — the mode itself: off by default, look and point behind the walls, stop at once. The platform is
// injected (see PROTOCOL.md):
//   platform.context()                     → the context walls.mjs reads
//   platform.capture(signal)               → { mime, data (base64), width, height, screen }
//   platform.scrub?(frame)                 → { frame } or { refused: reason }
//   platform.draw(marks, frame) / clear()
//   platform.log?(entry)                   one line per act: what, where, why — never the picture
//   platform.perform?(action, frame, signal) / userMoved?()   acting; a platform without them only looks and points
//   platform.startAct?()                   called once when an errand begins
import { checkWalls } from './walls.mjs';
import { ask } from './model.mjs';
import { runErrand } from './act.mjs';
import { STOP_RE, YES_RE, NO_RE, SCROLL_RE } from './actions.mjs';

export class Skydive {
  constructor({ platform, roads, deny = [], fetchImpl, now = () => Date.now(), minGapMs = 1000, sessionId = '', showMs = 700, settleMs = 800 }) {
    Object.assign(this, { platform, roads, deny, fetchImpl, now, minGapMs, sessionId, showMs, settleMs });
    this.errand = null;
    this.scrolled = '';
    this.on = false;
    this.last = 0;
    this.running = null;
    this.listeners = new Set();
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn({ on: this.on, busy: !!this.running, asking: !!this.errand?.pending }); }

  async setMode(on) {
    this.on = !!on;
    if (!this.on) await this.stop();
    await this.platform.mode?.(this.on);
    this.log({ what: this.on ? 'mode on' : 'mode off' });
    this.emit();
    return this.on;
  }

  /** Stop whatever is under way and take the drawing off the screen. */
  async stop() {
    this.running?.abort();
    this.running = null;
    this.errand = null;
    await this.platform.clear();
    this.emit();
  }

  log(entry) { try { this.platform.log?.(entry); } catch { /* a log that fails never breaks the act */ } }

  async guard() {
    let context;
    try { context = await this.platform.context(); } catch { context = null; }
    return { context, verdict: checkWalls(context, this.deny) };
  }

  refusal(verdict, question) {
    this.log({ what: 'refused', why: verdict.kind, question });
    return { ok: false, refused: verdict.kind, answer: verdict.reason };
  }

  /** One still behind the walls → { frame, context }, or the refusal. Walls run before the capture and after it. */
  async see(signal, question = '') {
    const wait = this.last + this.minGapMs - this.now();
    if (wait > 0) await this.pause(wait, signal);
    let guard = await this.guard();
    if (!guard.verdict.ok) return this.refusal(guard.verdict, question);
    await this.platform.clear();
    if (signal.aborted) return stopped();
    let frame = await this.platform.capture(signal);
    this.last = this.now();
    if (this.platform.scrub) {
      const judged = await this.platform.scrub(frame);
      if (judged.refused) return this.refusal({ kind: 'screen-text', reason: judged.refused }, question);
      frame = judged.frame;
    }
    // the screen may have changed while the picture was taken: check again right before it leaves
    guard = await this.guard();
    if (!guard.verdict.ok) return this.refusal(guard.verdict, question);
    if (signal.aborted) return stopped();
    return { frame, context: guard.context };
  }

  pause(ms, signal) {
    return new Promise((resolve) => {
      if (signal?.aborted || ms <= 0) return resolve();
      const t = setTimeout(resolve, ms);
      signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
    });
  }

  /** Do something on the screen ("do it", "turn that on"). */
  async act(goal) {
    if (!this.on) return { ok: false, refused: 'off', answer: 'Skydive mode is off. Ask to watch the screen first.' };
    if (!this.platform.perform) return { ok: false, refused: 'no-hands', answer: 'I can only look and point here.' };
    // preApproved: the person's yes was already taken where they are (another machine's window), for this errand
    this.errand = { goal: String(goal).slice(0, 500), history: [], pending: null, approved: !!this.preApproved };
    this.preApproved = false;
    return this.drive();
  }

  async drive() {
    const errand = this.errand;
    this.running?.abort();
    const run = new AbortController();
    this.running = run;
    this.emit();
    try {
      await this.platform.startAct?.();
      const result = await runErrand(this, errand, run.signal);
      if (!result.ask && this.errand === errand) this.errand = null;
      return result;
    } catch (err) {
      if (this.errand === errand) this.errand = null;
      if (run.signal.aborted) return stopped();
      this.log({ what: 'failed', why: err.message });
      return { ok: false, refused: 'failed', answer: `I could not do it: ${err.message}` };
    } finally {
      if (this.running === run) this.running = null;
      this.emit();
    }
  }

  /** The person's own yes — from their transcript or their click, never from the model. */
  approve() {
    if (!this.errand?.pending) return false;
    this.errand.approved = true;
    this.log({ what: 'approved', why: this.errand.goal });
    this.emit();
    return true;
  }

  async deny_() {
    if (!this.errand?.pending) return;
    this.log({ what: 'declined', why: this.errand.goal });
    await this.stop();
  }

  async confirm() {
    if (!this.errand?.pending) return { ok: false, refused: 'nothing', answer: 'Nothing is waiting for a yes.' };
    if (!this.errand.approved) return { ok: false, refused: 'no-yes', answer: 'I have not heard you agree. Shall I?' };
    return this.drive();
  }

  /**
   * The person's words as they are transcribed, partial ones included: "stop" stops now, "yes"/"no" answers a
   * waiting step, and a plain "scroll down" starts before the sentence ends.
   */
  async heard(text, { partial = false } = {}) {
    if (!this.on) return;
    const said = String(text || '').trim();
    if (!said) return;
    if (STOP_RE.test(said)) { if (this.running || this.errand) await this.stop(); return; }
    if (this.errand?.pending && !partial) {
      if (NO_RE.test(said)) return this.deny_();
      if (YES_RE.test(said)) this.approve();
      return;
    }
    const scroll = said.match(SCROLL_RE);
    const already = this.scrolled;
    if (!partial) this.scrolled = '';
    if (!scroll || already || !this.platform.perform || this.running) return;
    if (partial) this.scrolled = scroll[0];
    const guard = await this.guard();
    if (!guard.verdict.ok) return;
    const up = /up|upp/i.test(scroll[2]);
    await this.platform.startAct?.();
    await this.platform.perform({ do: 'scroll', x: 500, y: 500, dy: up ? -5 : 5 }, null);
    this.log({ what: 'did scroll', where: guard.context.active?.app || '', why: scroll[0] });
  }

  /** Look at the screen and answer; with `point`, draw on what was asked for. */
  async look(question, { point = false } = {}) {
    if (!this.on) return { ok: false, refused: 'off', answer: 'Skydive mode is off. Ask to watch the screen first.' };
    this.running?.abort();
    const run = new AbortController();
    this.running = run;
    this.emit();
    try {
      const wait = this.last + this.minGapMs - this.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      const seen = await this.see(run.signal, question);
      if (seen.refused) return seen.refused === 'stopped' ? stopped() : seen;
      const { frame, context } = seen;
      const reply = await ask(this.roads, { question, context, frame, point },
        { fetchImpl: this.fetchImpl, signal: run.signal, sessionId: this.sessionId });
      if (run.signal.aborted) return stopped();
      if (point && reply.marks.length) await this.platform.draw(reply.marks, frame);
      this.log({ what: point ? 'point' : 'look', where: context.active?.app || '', why: question, road: reply.road, marks: reply.marks.length });
      return { ok: true, answer: reply.answer, marks: reply.marks, road: reply.road };
    } catch (err) {
      if (run.signal.aborted) return stopped();
      this.log({ what: 'failed', why: err.message });
      return { ok: false, refused: 'failed', answer: `I could not look: ${err.message}` };
    } finally {
      if (this.running === run) this.running = null;
      this.emit();
    }
  }
}

const stopped = () => ({ ok: false, refused: 'stopped', answer: 'Stopped.' });
