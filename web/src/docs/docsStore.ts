import { create } from 'zustand';
import type { ServerEvent } from '@shared/types';
import { docsApi, type DocItem, type DocView } from '../lib/docsApi';
import { api } from '../lib/api';
import { useStore } from '../store';
import { matchDocCommand, onHeard } from './voice-commands';

/** What the agent just wrote: the range it touched and the one-line note it gave. The page lights it for a while. */
export interface Mark { id: string; from: number; len: number; note: string; by: string; at: number }
interface Reveal { id: string; from: number; len: number; shown: number }

interface DocsState {
  open: boolean;
  docs: DocItem[];
  current: string | null;
  cache: Record<string, DocView>;
  mark: Mark | null;
  reveal: Reveal | null;
  /** A line for the status strip: what just happened, in words. */
  said: string | null;
  error: string | null;
  load(): Promise<void>;
  select(id: string): Promise<void>;
  openPath(path: string): Promise<void>;
  create(title: string, kind: DocView['kind'], body?: string): Promise<void>;
  type(id: string, body: string): void;
  undo(): Promise<void>;
  save(): Promise<void>;
  closeDoc(id: string): Promise<void>;
  setOpen(open: boolean): void;
  event(ev: Extract<ServerEvent, { type: 'doc' }>): Promise<void>;
  say(text: string | null): void;
}

let sayTimer: ReturnType<typeof setTimeout> | undefined;
let revealTimer: ReturnType<typeof setInterval> | undefined;
const typing = new Map<string, { t: ReturnType<typeof setTimeout>; body: string }>();

export const useDocs = create<DocsState>((set, get) => ({
  open: false, docs: [], current: null, cache: {}, mark: null, reveal: null, said: null, error: null,

  say(text) {
    clearTimeout(sayTimer);
    set({ said: text });
    if (text) sayTimer = setTimeout(() => set({ said: null }), 6000);
  },

  setOpen(open) { set({ open }); if (open) get().load().catch(() => {}); },

  async load() {
    try {
      const { docs } = await docsApi.list();
      set((s) => ({ docs, error: null, current: s.current && docs.some((d) => d.id === s.current) ? s.current : docs[0]?.id ?? null }));
      const cur = get().current;
      if (cur && !get().cache[cur]) await get().select(cur);
    } catch (e) { set({ error: (e as Error).message }); }
  },

  async select(id) {
    try {
      const d = await docsApi.get(id);
      set((s) => ({ current: id, cache: { ...s.cache, [id]: d }, error: null }));
    } catch (e) { set({ error: (e as Error).message }); }
  },

  async openPath(path) {
    try {
      const d = await docsApi.openPath(path);
      set((s) => ({ open: true, current: d.id, cache: { ...s.cache, [d.id]: d }, error: null }));
      await get().load();
    } catch (e) { set({ error: (e as Error).message }); }
  },

  async create(title, kind, body = '') {
    try {
      const d = await docsApi.create(title, kind, body);
      set((s) => ({ open: true, current: d.id, cache: { ...s.cache, [d.id]: d }, error: null }));
      await get().load();
    } catch (e) { set({ error: (e as Error).message }); }
  },

  // his own typing: shown at once, sent after a pause, merged into one version by the server
  type(id, body) {
    const d = get().cache[id];
    if (!d) return;
    set((s) => ({ cache: { ...s.cache, [id]: { ...d, body } }, reveal: null }));
    const prev = typing.get(id);
    if (prev) clearTimeout(prev.t);
    typing.set(id, { body, t: setTimeout(() => { typing.delete(id); docsApi.type(id, body).then((r) => set((s) => ({ cache: { ...s.cache, [id]: r.doc } }))).catch((e) => set({ error: (e as Error).message })); }, 700) });
  },

  async undo() {
    const id = get().current;
    const d = id ? get().cache[id] : null;
    if (!id || !d) return;
    try {
      // anything he was still typing is sent first, so "undo" takes back the last real change
      const p = typing.get(id);
      if (p) { clearTimeout(p.t); typing.delete(id); await docsApi.type(id, p.body); }
      const fresh = await docsApi.get(id);
      const r = await docsApi.undo(id, fresh.head);
      set((s) => ({ cache: { ...s.cache, [id]: r }, reveal: null, mark: null, error: null }));
      get().say('Undone.');
    } catch (e) { set({ error: (e as Error).message }); }
  },

  async save() {
    const id = get().current;
    if (!id) return;
    try {
      const p = typing.get(id);
      if (p) { clearTimeout(p.t); typing.delete(id); await docsApi.type(id, p.body); }
      const r = await docsApi.save(id);
      await get().select(id);
      get().say(`Saved to ${r.path}.`);
    } catch (e) { set({ error: (e as Error).message }); }
  },

  async closeDoc(id) {
    try {
      await docsApi.close(id);
      set((s) => { const cache = { ...s.cache }; delete cache[id]; return { cache, current: s.current === id ? null : s.current }; });
      await get().load();
    } catch (e) { set({ error: (e as Error).message }); }
  },

  // the server told us a document changed: an agent wrote, or he undid something by voice
  async event(ev) {
    const mine = ev.by === 'you';
    if (ev.action === 'closed') { set((s) => { const cache = { ...s.cache }; delete cache[ev.id]; return { cache, current: s.current === ev.id ? null : s.current }; }); await get().load(); return; }
    if (ev.action === 'created') {
      await get().load();
      if (!mine) { set({ open: true }); await get().select(ev.id); get().say(`${ev.by ?? 'An agent'} made “${ev.title ?? 'a document'}”.`); }
      return;
    }
    if (ev.action === 'renamed') { await get().load(); await get().select(ev.id); return; }
    if (ev.action === 'saved') { await get().select(ev.id); return; }
    // edited or undone: his own typing is already on the page; everything else is read fresh
    if (mine && ev.action === 'edited') return;
    const wasHere = get().current === ev.id;
    await get().select(ev.id);
    if (!wasHere) set({ current: ev.id });
    if (!mine) set({ open: true });
    const inserted = ev.inserted ?? 0;
    if (ev.action === 'undone' || (ev.from === undefined)) { set({ mark: null, reveal: null }); if (ev.note) get().say(ev.note); return; }
    set({ mark: { id: ev.id, from: ev.from, len: inserted, note: ev.note ?? '', by: ev.by ?? 'agent', at: Date.now() } });
    if (ev.note) get().say(`${ev.by ?? 'Agent'}: ${ev.note}`);
    // the new text is written onto the page, not dropped: a few characters at a time, in 1.5 s at most
    if (!mine && inserted > 0) {
      clearInterval(revealTimer);
      const step = Math.max(2, Math.ceil(inserted / 40));
      set({ reveal: { id: ev.id, from: ev.from, len: inserted, shown: 0 } });
      revealTimer = setInterval(() => {
        const r = get().reveal;
        if (!r || r.id !== ev.id) { clearInterval(revealTimer); return; }
        const shown = Math.min(r.len, r.shown + step);
        set({ reveal: shown >= r.len ? null : { ...r, shown } });
        if (shown >= r.len) clearInterval(revealTimer);
      }, 35);
    }
  },
}));

/** What the page shows while the agent's last insertion is still being written (the rest of it is not on the page yet). */
export function shownBody(body: string, id: string, reveal: Reveal | null): string {
  if (!reveal || reveal.id !== id) return body;
  return body.slice(0, reveal.from + reveal.shown) + body.slice(reveal.from + reveal.len);
}

// ---------- his voice: the short commands work the panel at once; everything else is speech for the agent ----------
onHeard((said) => {
  const cmd = matchDocCommand(said);
  const s = useDocs.getState();
  if (!cmd) return;
  if (cmd === 'show') { if (!s.open || !s.current) s.setOpen(true); return; }
  if (!s.open || !s.current) return; // with no panel open the words belong to the conversation
  if (cmd === 'undo') void s.undo();
  else if (cmd === 'save') void s.save();
  else if (cmd === 'stop') { const bot = useStore.getState().selectedBotId; if (bot) api.interrupt(bot).catch(() => {}); }
});

// For a proof in the real window (DevTools): say a line as if he had spoken it in a call. It only does what the page itself can already do.
if (typeof window !== 'undefined') (window as unknown as { __ymirDocsHeard?: (t: string) => void }).__ymirDocsHeard = (t) => { void import('./voice-commands').then((m) => m.heard(t)); };
