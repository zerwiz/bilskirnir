import { create } from 'zustand';
import type { Bot, ComputerState, LiveState, Routine, Row, ServerEvent, User } from '@shared/types';
import { api } from './lib/api';

export type ModalKind = 'create' | 'search' | 'apps' | 'group' | 'conversations' | null;

interface Transcript { generation: number; bySeq: Record<number, Row>; loaded: boolean }

interface State {
  user: User | null;
  devLogin: boolean;
  /** Google sign-in through Composio is really set up here, and the hall has not already named the person. */
  googleLogin: boolean;
  /** Why the hall's own sign-in was not taken, in words (one login, 2026-12-12). */
  hallRefused: string | null;
  authChecked: boolean;

  bots: Bot[];
  live: Record<string, LiveState>;
  selectedBotId: string | null;
  transcripts: Record<string, Transcript>;
  routines: Record<string, Routine[]>;
  computer: ComputerState | null;
  /** Bumped on every `connections` event so open views can refetch. */
  connectionsVersion: number;
  /** Bumped per agent when its hands saw something new (the Preview tab reloads). */
  handsVersion: Record<string, number>;
  sseConnected: boolean;

  detailsOpen: boolean;
  /** The right sidebar's tab (plan 259 §15.10): Activity, Errands, the shelf, Files, Preview. */
  detailsTab: 'activity' | 'tasks' | 'library' | 'files' | 'preview';
  /** The file the Files tab shows: an absolute path named in a reply. */
  filePath: string | null;
  sidebarCollapsed: boolean;
  /** Narrow screens only: the rooms list slides in as a drawer. Never remembered. */
  drawerOpen: boolean;
  modal: ModalKind;
  viewerOpen: boolean;
  /** How the large computer view opens, and the mode it is in while open. */
  viewerMode: 'watch' | 'control';
  /** One line shown under the large computer view while the person is driving (e.g. a sign-in to finish). */
  viewerHint: string | null;
  /** The large view fills the whole screen (the phone's own full screen: a bar floats, the voice stays on). */
  viewerFull: boolean;
  /** Vár's computer use, per agent: on, busy, waiting for a yes, and what she is drawing. */
  skydive: Record<string, SkydiveView>;

  checkAuth(): Promise<void>;
  loadBots(): Promise<void>;
  selectBot(id: string): void;
  loadRows(id: string): Promise<void>;
  loadRoutines(id: string): Promise<void>;
  loadComputer(): Promise<void>;
  upsertRows(botId: string, generation: number, rows: Row[]): void;
  handleEvent(ev: ServerEvent): void;
  setModal(m: ModalKind): void;
  set(p: Partial<State>): void;
}

const LS_SELECTED = 'grokbot.selectedBot';
const LS_DETAILS = 'grokbot.detailsOpen';
const LS_SIDEBAR = 'grokbot.sidebarCollapsed';
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
/** The width at which the details stop being a third column and become an overlay (shell.css). */
export const WIDE_QUERY = '(min-width: 1181px)';
export const isWide = () => { try { return window.matchMedia(WIDE_QUERY).matches; } catch { return true; } };

/** A mark Vár draws on her screen: coordinates are 0..1000 of the picture. */
export type SkydiveMark =
  | { type: 'box'; x1: number; y1: number; x2: number; y2: number; label?: string }
  | { type: 'arrow'; x1: number; y1: number; x2: number; y2: number; label?: string }
  | { type: 'label'; x: number; y: number; text: string };
export interface SkydiveView { on: boolean; busy: boolean; asking: boolean; ask: string; marks: SkydiveMark[] }

export const useStore = create<State>((set, get) => ({
  user: null,
  devLogin: false,
  googleLogin: false,
  hallRefused: null,
  authChecked: false,
  bots: [],
  live: {},
  selectedBotId: lsGet(LS_SELECTED),
  transcripts: {},
  routines: {},
  computer: null,
  connectionsVersion: 0,
  handsVersion: {},
  sseConnected: false,
  // On a narrow screen the details are an overlay, so they open closed and the choice is not remembered.
  detailsOpen: isWide() && lsGet(LS_DETAILS) !== '0',
  detailsTab: 'activity',
  filePath: null,
  sidebarCollapsed: lsGet(LS_SIDEBAR) === '1',
  drawerOpen: false,
  modal: null,
  viewerOpen: false,
  viewerMode: 'watch',
  viewerHint: null,
  viewerFull: false,
  skydive: {},

  async checkAuth() {
    try {
      const { user, devLogin, googleLogin, hallRefused } = await api.me();
      set({ user, devLogin, googleLogin: !!googleLogin, hallRefused: hallRefused ?? null, authChecked: true });
    } catch {
      set({ user: null, authChecked: true });
    }
  },

  async loadBots() {
    const { bots, live } = await api.bots();
    const liveMap: Record<string, LiveState> = {};
    for (const l of live) liveMap[l.botId] = l;
    const sel = get().selectedBotId;
    const selectedBotId = sel && bots.some((b) => b.id === sel) ? sel : (bots.find((b) => b.isPrimary) ?? bots[0])?.id ?? null;
    set({ bots, live: liveMap });
    if (selectedBotId !== get().selectedBotId || !get().transcripts[selectedBotId ?? '']) {
      if (selectedBotId) get().selectBot(selectedBotId);
    }
  },

  selectBot(id) {
    set({ selectedBotId: id });
    lsSet(LS_SELECTED, id);
    const t = get().transcripts[id];
    if (!t?.loaded) get().loadRows(id).catch(console.error);
    get().loadRoutines(id).catch(console.error);
    const bot = get().bots.find((b) => b.id === id);
    if (bot?.unread) api.markRead(id).catch(() => {});
  },

  async loadRows(id) {
    const { generation, rows } = await api.rows(id);
    const bySeq: Record<number, Row> = {};
    for (const r of rows) bySeq[r.seq] = r;
    // Merge with anything that streamed in while we were fetching.
    const prev = get().transcripts[id];
    if (prev && prev.generation === generation) {
      for (const r of Object.values(prev.bySeq)) if (!bySeq[r.seq] || bySeq[r.seq].updatedSeq < r.updatedSeq) bySeq[r.seq] = r;
    }
    set((s) => ({ transcripts: { ...s.transcripts, [id]: { generation, bySeq, loaded: true } } }));
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('fixtures')) {
      import('./dev/fixtures').then((m) => m.injectFixtures());
    }
  },

  async loadRoutines(id) {
    const { routines } = await api.routines(id);
    set((s) => ({ routines: { ...s.routines, [id]: routines } }));
  },

  async loadComputer() {
    const { computer } = await api.computer();
    set({ computer });
  },

  upsertRows(botId, generation, rows) {
    set((s) => {
      const prev = s.transcripts[botId];
      if (prev && generation < prev.generation) return {};
      const base: Transcript = !prev || generation > prev.generation ? { generation, bySeq: {}, loaded: prev?.loaded ?? false } : prev;
      const bySeq = { ...base.bySeq };
      for (const r of rows) {
        const cur = bySeq[r.seq];
        if (!cur || r.updatedSeq >= cur.updatedSeq) bySeq[r.seq] = r;
      }
      return { transcripts: { ...s.transcripts, [botId]: { ...base, generation, bySeq } } };
    });
  },

  handleEvent(ev) {
    const s = get();
    switch (ev.type) {
      case 'hello':
      case 'ping':
        return;
      case 'rows':
        s.upsertRows(ev.botId, ev.generation, ev.rows);
        return;
      case 'cleared':
        set((st) => ({ transcripts: { ...st.transcripts, [ev.botId]: { generation: ev.generation, bySeq: {}, loaded: true } } }));
        return;
      case 'live':
        set((st) => ({ live: { ...st.live, [ev.state.botId]: ev.state } }));
        return;
      case 'roster':
        s.loadBots().catch(console.error);
        return;
      case 'bot': {
        const exists = s.bots.some((b) => b.id === ev.bot.id);
        // Opening a bot marks it read; keep the open bot at 0 unread.
        if (ev.bot.id === s.selectedBotId && ev.bot.unread > 0 && document.visibilityState === 'visible') api.markRead(ev.bot.id).catch(() => {});
        set((st) => ({ bots: exists ? st.bots.map((b) => (b.id === ev.bot.id ? ev.bot : b)) : [...st.bots, ev.bot] }));
        return;
      }
      case 'computer':
        set({ computer: ev.state });
        return;
      case 'routines':
        if (s.routines[ev.botId] || ev.botId === s.selectedBotId) s.loadRoutines(ev.botId).catch(console.error);
        return;
      case 'skydive':
        set((st) => ({ skydive: { ...st.skydive, [ev.botId]: { on: ev.on, busy: ev.busy, asking: ev.asking, ask: ev.ask, marks: ev.marks as SkydiveMark[] } } }));
        return;
      case 'hands':
        set((st) => ({ handsVersion: { ...st.handsVersion, [ev.botId]: (st.handsVersion[ev.botId] ?? 0) + 1 } }));
        return;
      case 'tasks':
      case 'memories':
        // Picked up by configStore.ts (Tasks view, Library/Tasks tabs, bot settings).
        window.dispatchEvent(new CustomEvent('grokbot:event', { detail: ev }));
        return;
      case 'connections':
        set((st) => ({ connectionsVersion: st.connectionsVersion + 1 }));
        return;
    }
  },

  setModal(modal) { set({ modal }); },

  set(p) {
    if (p.detailsOpen !== undefined && isWide()) lsSet(LS_DETAILS, p.detailsOpen ? '1' : '0');
    if (p.sidebarCollapsed !== undefined) lsSet(LS_SIDEBAR, p.sidebarCollapsed ? '1' : '0');
    set(p);
  },
}));

/** Rows for a bot, ordered by seq. */
export function sortedRows(t: Transcript | undefined): Row[] {
  if (!t) return [];
  return Object.values(t.bySeq).sort((a, b) => a.seq - b.seq);
}

export const displayName = (b: Pick<Bot, 'name' | 'label'>) => (b.label ? `${b.name} · ${b.label}` : b.name);

export function useSelectedBot(): Bot | undefined {
  return useStore((s) => s.bots.find((b) => b.id === s.selectedBotId));
}

/** Open a path named in a reply in the right sidebar's Files tab. */
export function openFile(path: string) {
  useStore.getState().set({ detailsOpen: true, detailsTab: 'files', filePath: path });
}
