// The in-browser voice agent. Grok Bot runs calls as a second, lightweight agent against a realtime API
// (the house's own engine by default, or xAI's) that speaks as the bot and relays real work to the bot's main text agent (send_task). Results come
// back through the normal transcript stream and are injected into the call as [work_landed] notes.
import { create } from 'zustand';
import type { Row } from '@shared/types';
import { sortedRows, useStore } from '../store';
import { voiceApi, type VoiceSession } from './api';
import { heard as heardDocs } from '../docs/voice-commands';
import { stripControlMarkup } from '@shared/lib/markup';
import { CONNECT_WAIT_MS, WAKING_NOTE_AFTER_MS } from './connect-wait';
import { MicCapture, PcmPlayer, base64ToPcm, createAudioContext, micErrorMessage, openMic, pcmToBase64 } from './audio';

export interface Caption { id: string; role: 'user' | 'assistant'; text: string; /** as heard, before a model's control markup is taken out */ raw: string; final: boolean }

export type CallStatus = 'idle' | 'connecting' | 'live' | 'ending' | 'error';

interface VoiceState {
  status: CallStatus;
  botId: string | null;
  callId: string | null;
  muted: boolean;
  /** paused: she neither hears nor speaks until resumed — the call and her work go on (2026-11-22) */
  paused: boolean;
  /** The line was lost mid-call and is being opened again. */
  reconnecting: boolean;
  /** Connecting has taken long enough that the house voice is probably waking from sleep. */
  waking: boolean;
  /** Bot audio is playing. */
  speaking: boolean;
  /** Server VAD hears the user. */
  listening: boolean;
  /** A response is being generated but no audio yet. */
  thinking: boolean;
  /** send_task requests still running in the text agent. */
  working: { seq: number; request: string }[];
  captions: Caption[];
  error: string | null;
  startedAt: number | null;
}

export const useVoice = create<VoiceState>(() => ({
  status: 'idle', botId: null, callId: null, muted: false, paused: false, waking: false, reconnecting: false, speaking: false, listening: false, thinking: false,
  working: [], captions: [], error: null, startedAt: null,
}));

const setV = (p: Partial<VoiceState>) => useVoice.setState(p);

let current: VoiceCall | null = null;

/** Start a call with a bot. Must be called from a user gesture (click) so audio can start. */
export function startCall(botId: string) {
  if (current && !current.ended) {
    if (current.botId === botId) return;
    current.end();
  }
  current = new VoiceCall(botId);
  void current.start();
}

export function endCall() { current?.end(); }
/** The voice settings changed during a call with this bot: the call takes the new voice at once. */
export function updateCallVoice(botId: string, voice: string, speed?: number) { if (current && !current.ended && current.botId === botId) current.setVoice(voice, speed); }
export function toggleMute() { current?.setMuted(!useVoice.getState().muted); }
/** Pause: her voice is silenced and the mic closed; the call stays up and her work on her computer goes on. */
export function togglePause() { current?.setPaused(!useVoice.getState().paused); }
export function callLevels(): { out: number; mic: number } {
  return current && !current.ended ? { out: current.player.level(), mic: current.micLevel() } : { out: 0, mic: 0 };
}
export const isCallActive = (s: VoiceState = useVoice.getState()) => s.status === 'connecting' || s.status === 'live';

type Json = Record<string, any>;

interface PendingTask { seq: number; request: string; since: number; startedBusy: boolean; sawRunning: boolean; awaitingNoted: boolean; doneSince: number | null }

class VoiceCall {
  ended = false;
  readonly ctx: AudioContext;
  readonly player: PcmPlayer;
  private mic: MicCapture | null = null;
  private ws: WebSocket | null = null;
  private sess: VoiceSession | null = null;
  private ready = false;
  private responseActive = false;
  private responseSpoke = false;
  private responseId: string | null = null;
  /** Response the user talked over; its late audio deltas are dropped. */
  private interruptedId: string | null = null;
  private userSpeaking = false;
  private inflight = new Map<string, { name: string; promise: Promise<string> }>();
  private handledCalls = new Set<string>();
  private tasks: PendingTask[] = [];
  private notes: string[] = [];
  private flushWaiting = false;
  private unsubStore: (() => void) | null = null;
  private checkTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private wakingTimer: ReturnType<typeof setTimeout> | null = null;
  private onUnload = () => { if (this.sess && !this.ended) voiceApi.endBeacon(this.botId, this.sess.callId, this.transcript()); };

  constructor(readonly botId: string) {
    // Created synchronously inside the click so autoplay policy lets it run.
    this.ctx = createAudioContext();
    this.player = new PcmPlayer(this.ctx);
    this.player.onStart = () => setV({ speaking: true, thinking: false });
    this.player.onIdle = () => setV({ speaking: false });
  }

  micLevel() { return useVoice.getState().muted ? 0 : this.mic?.level ?? 0; }

  async start() {
    setV({ status: 'connecting', botId: this.botId, callId: null, muted: false, paused: false, waking: false, reconnecting: false, speaking: false, listening: false, thinking: false, working: [], captions: [], error: null, startedAt: null });
    window.addEventListener('pagehide', this.onUnload);
    let stream: MediaStream;
    try {
      stream = await openMic();
    } catch (e) {
      this.end(micErrorMessage(e));
      return;
    }
    if (this.ended) { stream.getTracks().forEach((t) => t.stop()); return; }
    try {
      this.mic = new MicCapture(this.ctx, stream, (pcm) => this.sendAudio(pcm));
      await this.mic.start();
      this.stream = stream;
      for (const t of stream.getAudioTracks()) t.addEventListener('ended', () => this.end('The microphone was lost, so the call was ended — press the mic to call again.'));
      this.watchMic();
      this.sess = await voiceApi.session(this.botId);
      if (this.ended) { void voiceApi.end(this.botId, this.sess.callId, [], 'Cancelled'); return; }
      setV({ callId: this.sess.callId });
      this.connect(this.sess);
    } catch (e) {
      this.end((e as Error).message || 'Could not start the call');
    }
  }

  private connect(sess: VoiceSession) {
    // The house road hands back a same-origin path (our relay to Rödd's engine, cookie-checked); the xAI road
    // hands back xAI's URL and a short-lived secret carried in the subprotocol.
    const ws = sess.websocketUrl.startsWith('/')
      ? new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${sess.websocketUrl}`)
      : new WebSocket(sess.websocketUrl, [`xai-client-secret.${sess.clientSecret}`]);
    this.ws = ws;
    if (!this.ready) {
      this.wakingTimer = setTimeout(() => { if (!this.ready && !this.ended) setV({ waking: true }); }, WAKING_NOTE_AFTER_MS);
      this.connectTimer = setTimeout(() => { if (!this.ready) this.end('Couldn’t connect the call'); }, CONNECT_WAIT_MS);
    }
    ws.onopen = () => this.send({ type: 'session.update', session: sess.session });
    ws.onmessage = (m) => {
      if (typeof m.data !== 'string') return;
      try { this.handle(JSON.parse(m.data)); } catch (e) { console.warn('[voice] bad event', e); }
    };
    ws.onclose = (e) => {
      if (this.ended || this.ws !== ws) return;
      this.line = false;
      if (this.ready) { this.reopen(e.reason); return; }
      this.end(`Couldn’t connect the call${e.reason ? ` (${e.reason})` : ''}`);
    };
  }

  // 2026-12-15: a call dropped after 46 s ("Call dropped") when the line under it was lost (a phone changing network,
  // a proxy restart, the engine's seat lent away). A lost line is opened again, with the microphone kept, a few times
  // before the call is ended: the operator sees "Reconnecting…", not a dead call.
  static readonly REOPEN_DELAYS_MS = [500, 1500, 3000, 6000, 10000, 15000];
  private line = false;
  private reopenTimer: ReturnType<typeof setTimeout> | null = null;
  private reopens = 0;
  private reopen(reason: string) {
    if (this.ended || !this.sess) return;
    setV({ reconnecting: true });
    const wait = VoiceCall.REOPEN_DELAYS_MS[this.reopens];
    if (wait === undefined) { this.end(`Call dropped${reason ? ` (${reason})` : ''}`); return; }
    this.reopens++;
    this.reopenTimer = setTimeout(() => {
      if (this.ended || !this.sess) return;
      this.responseActive = false; this.player.clear();
      this.connect(this.sess);
      // an attempt that gets no answer is not waited on for ever: the next delay is tried
      const attempt = this.ws;
      setTimeout(() => { if (!this.ended && this.ws === attempt && !this.line) { try { attempt?.close(); } catch { /* ignore */ } this.reopen('no answer'); } }, 20000);
    }, wait);
  }

  private send(ev: Json) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(ev));
  }

  // plan 275 (2026-11-13): the call watches its own microphone. A call whose sound stopped arriving sat open and deaf
  // for 38 minutes, holding one of the engine's two seats; now it wakes its audio once, then ends with a plain word.
  private lastFrame = Date.now();
  private stream?: MediaStream;
  private micWatch?: ReturnType<typeof setInterval>;
  private watchMic() {
    this.micWatch = setInterval(() => {
      if (this.ended || !this.ready) return;
      // a track that ended (unplugged, taken by another app, stopped) still lets the worklet send silent frames
      if (this.stream && this.stream.getAudioTracks().every((t) => t.readyState === 'ended')) {
        this.end('The microphone was lost, so the call was ended — press the mic to call again.');
        return;
      }
      const quiet = Date.now() - this.lastFrame;
      if (quiet < 15000) return;
      if (this.ctx.state !== 'running') { void this.ctx.resume().catch(() => {}); return; }
      if (quiet > 30000) this.end('The microphone stopped sending sound, so the call was ended — press the mic to call again.');
    }, 5000);
  }

  /** A voice chosen during the call applies at once: the call's own session, sent again with the new voice. */
  setVoice(voice: string, speed?: number) {
    if (!this.sess || this.ended) return;
    const s: any = structuredClone(this.sess.session ?? {});
    s.audio = { ...(s.audio ?? {}), output: { ...(s.audio?.output ?? {}), voice, ...(speed ? { speed } : {}) } };
    this.sess = { ...this.sess, session: s };
    this.send({ type: 'session.update', session: s });
  }

  private sendAudio(pcm: Int16Array) {
    this.lastFrame = Date.now();
    if (!this.ready || !this.line || this.ended || useVoice.getState().muted) return;
    this.send({ type: 'input_audio_buffer.append', audio: pcmToBase64(pcm) });
  }

  setPaused(p: boolean) {
    this.setMuted(p);
    if (p) this.player.clear();
    setV({ paused: p });
  }

  setMuted(m: boolean) {
    if (this.mic) this.mic.muted = m;
    if (m && this.ready) this.send({ type: 'input_audio_buffer.clear' });
    setV({ muted: m, listening: m ? false : useVoice.getState().listening });
  }

  // ---------- realtime events ----------

  private handle(ev: Json) {
    switch (ev.type) {
      case 'session.updated':
        this.line = true;
        if (this.ready && useVoice.getState().reconnecting) { this.reopens = 0; setV({ reconnecting: false }); return; }
        if (!this.ready) {
          this.ready = true;
          if (this.connectTimer) clearTimeout(this.connectTimer);
          if (this.wakingTimer) clearTimeout(this.wakingTimer);
          setV({ status: 'live', waking: false, startedAt: Date.now() });
          this.watchTranscript();
          this.send({ type: 'response.create' }); // the bot greets first
        }
        return;

      case 'input_audio_buffer.speech_started':
        this.userSpeaking = true;
        setV({ listening: true });
        // Barge-in: stop talking and listen.
        if (this.player.playing) this.player.clear();
        if (this.responseActive) {
          this.interruptedId = this.responseId;
          this.send({ type: 'response.cancel' });
        }
        return;
      case 'input_audio_buffer.speech_stopped':
      case 'input_audio_buffer.committed':
        this.userSpeaking = false;
        setV({ listening: false });
        this.flushNotes();
        return;

      case 'conversation.item.added':
      case 'conversation.item.created': {
        const item = ev.item ?? {};
        if (item.role === 'user' && Array.isArray(item.content) && item.content.some((c: Json) => c?.type === 'input_audio')) {
          const t = item.content.find((c: Json) => c?.transcript)?.transcript;
          this.caption(item.id, 'user', t ?? '', !!t, 'set');
        }
        return;
      }
      // xAI sends the cumulative transcript in `.updated`; OpenAI sends `.delta` increments.
      case 'conversation.item.input_audio_transcription.updated':
        this.caption(ev.item_id, 'user', ev.transcript ?? '', false, 'set');
        return;
      case 'conversation.item.input_audio_transcription.delta':
        this.caption(ev.item_id, 'user', ev.delta ?? '', false, 'append');
        return;
      case 'conversation.item.input_audio_transcription.completed':
        this.caption(ev.item_id, 'user', ev.transcript ?? '', true, 'set');
        return;

      case 'response.created':
        this.responseActive = true;
        this.responseSpoke = false;
        this.responseId = ev.response?.id ?? null;
        setV({ thinking: true });
        return;
      case 'response.output_item.added':
        if (ev.item?.type === 'message') this.caption(ev.item.id, 'assistant', '', false, 'set');
        return;
      case 'response.output_audio_transcript.delta':
      case 'response.audio_transcript.delta':
      case 'response.output_text.delta':
      case 'response.text.delta':
        this.responseSpoke = true;
        this.caption(ev.item_id, 'assistant', ev.delta ?? '', false, 'append');
        return;
      case 'response.output_audio_transcript.done':
      case 'response.audio_transcript.done':
        if (ev.transcript) this.caption(ev.item_id, 'assistant', ev.transcript, true, 'set');
        return;
      case 'response.output_audio.delta':
      case 'response.audio.delta':
        if (ev.delta && !(this.interruptedId && ev.response_id === this.interruptedId)) {
          this.responseSpoke = true;
          if (!useVoice.getState().paused) this.player.push(base64ToPcm(ev.delta), this.sess?.sampleRate);
        }
        return;

      case 'response.function_call_arguments.done':
        this.startTool(ev.call_id, ev.name, ev.arguments);
        return;
      case 'response.done': {
        this.responseActive = false;
        setV({ thinking: false });
        for (const o of (ev.response?.output ?? []) as Json[]) if (o?.type === 'function_call') this.startTool(o.call_id, o.name, o.arguments);
        if (this.inflight.size) void this.finishTools(this.responseSpoke);
        else this.flushNotes();
        return;
      }

      case 'error': {
        const code = ev.error?.code ?? ev.code ?? '';
        if (/cancel/i.test(String(code)) || /no active response/i.test(String(ev.error?.message ?? ''))) return;
        console.warn('[voice] realtime error', ev.error ?? ev);
        if (!this.ready) this.end(ev.error?.message ?? 'Voice service error');
        return;
      }
    }
  }

  // plan 275 (2026-11-13), at the Allfather's word: "the chat I'm having on streaming voice is not getting into the
  // session's chat". Every line, his and the agent's, goes into the room the moment it settles — once.
  private posted = new Set<string>();
  private settle(id: string, role: Caption['role'], text: string) {
    const t = text.trim();
    if (!t || this.posted.has(id) || !this.sess) return;
    this.posted.add(id);
    if (role === 'user') heardDocs(t);
    voiceApi.line(this.botId, this.sess.callId, role, t).catch(() => this.posted.delete(id));
  }

  private caption(id: string | undefined, role: Caption['role'], text: string, final: boolean, mode: 'set' | 'append') {
    if (!id) return;
    const caps = useVoice.getState().captions;
    const i = caps.findIndex((c) => c.id === id);
    if (i < 0) {
      const shown = role === 'assistant' ? stripControlMarkup(text, !final) : text;
      setV({ captions: [...caps, { id, role, text: shown, raw: text, final }].slice(-200) });
      if (final) this.settle(id, role, shown);
      return;
    }
    const prev = caps[i];
    const raw = mode === 'append' ? prev.raw + text : text || prev.raw;
    const next = { ...prev, raw, text: role === 'assistant' ? stripControlMarkup(raw, !(final || prev.final)) : raw, final: final || prev.final };
    const copy = caps.slice();
    copy[i] = next;
    setV({ captions: copy });
    if (next.final && !prev.final) this.settle(id, role, next.text);
  }

  transcript() {
    return useVoice.getState().captions.filter((c) => c.text.trim()).map((c) => ({ role: c.role, text: c.text.trim() }));
  }

  // ---------- relay tools ----------

  private startTool(callId: string | undefined, name: string | undefined, rawArgs: string | undefined) {
    if (!callId || !name || this.handledCalls.has(callId)) return;
    this.handledCalls.add(callId);
    let args: Json = {};
    try { args = rawArgs ? JSON.parse(rawArgs) : {}; } catch { /* model sent bad JSON */ }
    let promise: Promise<string>;
    if (name === 'end_the_call') promise = Promise.resolve('Ending the call.');
    else {
      // Show "working" right away; replaced by the real task once the server answers.
      const placeholder = { seq: -1, request: String(args.request ?? '') };
      const dropOptimistic = () => setV({ working: useVoice.getState().working.filter((x) => x !== placeholder) });
      if (name === 'send_task') setV({ working: [...useVoice.getState().working, placeholder] });
      promise = voiceApi.tool(this.botId, this.sess!.callId, name, args)
        .then((r) => {
          if (name === 'send_task') {
            dropOptimistic();
            if (r.taskSeq) this.addTask(r.taskSeq, String(args.request ?? ''));
          }
          return r.output;
        })
        .catch((e) => {
          if (name === 'send_task') dropOptimistic();
          return `Tool error: ${(e as Error).message}. Tell the user it didn't go through.`;
        });
    }
    this.inflight.set(callId, { name, promise });
  }

  private async finishTools(spoke: boolean) {
    const batch = [...this.inflight.entries()];
    this.inflight.clear();
    const outputs = await Promise.all(batch.map(([, b]) => b.promise));
    if (this.ended) return;
    // Every output first, then a single response.create (xAI parallel-call rule).
    batch.forEach(([callId], i) => this.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: outputs[i] } }));
    if (batch.some(([, b]) => b.name === 'end_the_call')) {
      await this.player.whenIdle(8000);
      this.end();
      return;
    }
    // A hand-off the bot already announced needs no follow-up turn; read tools do.
    const needsReply = !spoke || batch.some(([, b]) => b.name !== 'send_task');
    if (needsReply) {
      await this.player.whenIdle(8000); // don't talk over the current sentence
      if (!this.ended && !this.responseActive && !this.inflight.size) this.send({ type: 'response.create' });
    } else this.flushNotes();
  }

  // ---------- work_landed: watch the text agent finish what was asked by voice ----------

  private addTask(seq: number, request: string) {
    const live = useStore.getState().live[this.botId];
    this.tasks.push({ seq, request, since: Date.now(), startedBusy: !!live?.isRunning, sawRunning: false, awaitingNoted: false, doneSince: null });
    this.syncWorking();
    this.scheduleCheck(800);
  }

  private syncWorking() {
    const optimistic = useVoice.getState().working.filter((x) => x.seq === -1);
    setV({ working: [...this.tasks.map((t) => ({ seq: t.seq, request: t.request })), ...optimistic] });
  }

  private watchTranscript() {
    this.unsubStore = useStore.subscribe((s, prev) => {
      if (!this.tasks.length) return;
      if (s.live[this.botId] !== prev.live[this.botId] || s.transcripts[this.botId] !== prev.transcripts[this.botId]) {
        if (s.live[this.botId]?.isRunning) for (const t of this.tasks) t.sawRunning = true;
        this.scheduleCheck(400);
      }
    });
  }

  private scheduleCheck(ms: number) {
    if (this.checkTimer) clearTimeout(this.checkTimer);
    if (this.micWatch) clearInterval(this.micWatch);
    this.checkTimer = setTimeout(() => this.checkTasks(), ms);
  }

  private checkTasks() {
    if (this.ended || !this.tasks.length) return;
    const st = useStore.getState();
    const live = st.live[this.botId];
    const rows = sortedRows(st.transcripts[this.botId]);
    const now = Date.now();
    let recheck = false;
    for (const task of [...this.tasks]) {
      if (live?.isRunning) task.sawRunning = true;
      const after = rows.filter((r) => r.seq > task.seq);
      if (live?.awaiting) {
        if (!task.awaitingNoted) {
          task.awaitingNoted = true;
          this.queueNote(`The work you handed off ("${clip(task.request, 160)}") is paused and needs ${this.firstName()}'s OK in the chat: ${live.awaiting.reason}. Tell them it's waiting for their approval on screen.`);
        }
        task.doneSince = null;
        continue;
      }
      task.awaitingNoted = false;
      const replies = after.filter((r) => r.body.type === 'message' && r.body.role === 'assistant' && !r.body.streaming);
      const streaming = after.some((r) => r.body.type === 'message' && r.body.streaming);
      const finished = !live?.isRunning && !streaming && (replies.length > 0 || (task.sawRunning && !task.startedBusy)) && now - task.since > 1500;
      if (!finished) { task.doneSince = null; continue; }
      // Stay "finished" for a moment: back-to-back queued turns briefly look idle.
      if (task.doneSince === null) { task.doneSince = now; recheck = true; continue; }
      if (now - task.doneSince < 1200) { recheck = true; continue; }
      this.tasks = this.tasks.filter((t) => t !== task);
      this.queueNote(landedNote(task.request, replies, after));
    }
    this.syncWorking();
    if (recheck) this.scheduleCheck(700);
  }

  private firstName() {
    return (useStore.getState().user?.name ?? '').split(/\s+/)[0] || 'the user';
  }

  private queueNote(text: string) {
    this.notes.push(text);
    this.flushNotes();
  }

  private flushNotes() {
    if (!this.ready || this.ended || !this.notes.length) return;
    if (this.responseActive || this.userSpeaking || this.inflight.size) return; // retried on response.done / speech_stopped
    if (this.player.playing) {
      if (!this.flushWaiting) {
        this.flushWaiting = true;
        void this.player.whenIdle().then(() => { this.flushWaiting = false; this.flushNotes(); });
      }
      return;
    }
    const text = this.notes.splice(0).map((n) => `[work_landed] ${n}`).join('\n\n');
    // A user-role item: the voice model ignores system-role items mid-call (tested), but relays these.
    this.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `${text}\n\n(Automatic note from your text agent, not spoken by ${this.firstName()}. Tell them the outcome now, briefly.)` }] } });
    this.send({ type: 'response.create' });
  }

  // ---------- teardown ----------

  end(error?: string) {
    if (this.ended) return;
    this.ended = true;
    window.removeEventListener('pagehide', this.onUnload);
    if (this.connectTimer) clearTimeout(this.connectTimer);
    if (this.wakingTimer) clearTimeout(this.wakingTimer);
    if (this.reopenTimer) clearTimeout(this.reopenTimer);
    if (this.checkTimer) clearTimeout(this.checkTimer);
    this.unsubStore?.();
    try { this.ws?.close(1000, 'call ended'); } catch { /* ignore */ }
    this.mic?.stop();
    this.player.dispose();
    void this.ctx.close().catch(() => {});
    const transcript = this.transcript();
    if (this.sess) void voiceApi.end(this.botId, this.sess.callId, transcript, error).catch((e) => console.warn('[voice] end failed', e));
    if (current === this) current = null;
    if (error) {
      setV({ status: 'error', error, waking: false, reconnecting: false, speaking: false, listening: false, thinking: false, working: [] });
      setTimeout(() => { if (useVoice.getState().status === 'error' && !current) setV({ status: 'idle', botId: null, error: null }); }, 6000);
    } else {
      setV({ status: 'idle', botId: null, callId: null, waking: false, reconnecting: false, speaking: false, listening: false, thinking: false, working: [], startedAt: null });
    }
  }
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function landedNote(request: string, replies: Row[], after: Row[]): string {
  const text = replies.map((r) => (r.body.type === 'message' ? r.body.text : '')).join('\n\n').trim();
  const waiting = after
    .map((r) => r.body)
    .filter((b) => b.type === 'card' && b.status === 'pending')
    .map((b) => (b.type === 'card' ? (b.card === 'approval' ? b.title : b.card === 'question' ? `a question: ${b.question}` : b.card === 'connect' ? `connecting ${b.toolkitName}` : 'a draft to review') : ''));
  return `The work you handed off just finished. Request: "${clip(request, 200)}". ${text ? `Your text agent replied:\n"""\n${clip(text, 1800)}\n"""` : 'It finished without a written reply.'}${waiting.length ? `\nStill waiting on the user in the chat: ${waiting.join('; ')}.` : ''}`;
}

/** Play a short TTS sample through the same PCM path the call uses. */
export async function previewVoice(p: { botId: string; voice?: string; speed?: number; language?: string }): Promise<void> {
  const ctx = createAudioContext();
  const player = new PcmPlayer(ctx);
  try {
    const pcm = await voiceApi.preview(p);
    // Feed it in 100 ms chunks, like realtime deltas.
    for (let i = 0; i < pcm.length; i += 2400) player.push(pcm.subarray(i, i + 2400));
    await player.whenIdle(30000);
  } finally {
    player.dispose();
    void ctx.close().catch(() => {});
  }
}
