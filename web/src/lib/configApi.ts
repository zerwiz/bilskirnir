import type { Bot, ComputerState, EngineInfo, HermesCapabilities, LibraryFile, Memory, Routine, Skill, Task, Toolkit } from '@shared/types';
import { ApiError } from './api';

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = ((await res.json()) as { error?: string }).error ?? msg; } catch { /* not json */ }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

export interface BotSettingsBundle {
  memories: Memory[];
  skills: Skill[];
  routines: Routine[];
  tasks: Task[];
  memory: { lastConsolidatedAt: number | null; historyChars: number; compactAtChars: number; lastCompaction: { method: string; created_at: number } | null };
}

export interface LibraryListing { status: 'ok' | 'asleep' | 'error'; path: string; files: LibraryFile[]; error?: string }

export interface ComputerDetails {
  computer: ComputerState;
  screens: { botId: string; screenId: string; lastUsedAt: number }[];
  hibernation: { idleMinutes: number; viewers: number; dryRun: boolean };
}

export type BotPatch = Partial<Pick<Bot, 'name' | 'label' | 'description' | 'instructions' | 'avatarShape' | 'avatarColor' | 'effort' | 'mode' | 'tools'>>;

export interface ModelRow { id: string; allowed: boolean; reason?: string }
export interface ModelProvider {
  id: string; name: string; baseUrl: string; local: boolean; sources: string[];
  status: 'ok' | 'needs-key' | 'unreachable' | 'from-config'; note?: string; models: ModelRow[];
  /** Where the key was found, in words — never the key. */
  key: string; hasKey: boolean; added?: boolean;
}
export interface ModelsView {
  at: string; policed: boolean; allowList: string | null; providers: ModelProvider[];
  bots: { id: string; name: string; primary: boolean; model: string | null; providerId: string | null }[];
  presets: { id: string; name: string; baseUrl: string; needsKey: boolean; local: boolean; keyHint?: string }[];
}

export const configApi = {
  models: () => req<ModelsView>('GET', '/models'),
  /** choose a model from the house's catalog for this agent; written into its Hermes home, key included (plan 275) */
  fallback: (botId: string) => req<{ fallback: { model: string; baseUrl: string } | null }>('GET', `/bots/${botId}/fallback`),
  setFallback: (botId: string, providerId: string | null, model?: string) => req<{ ok: true; fallback: string | null }>('POST', `/bots/${botId}/fallback`, { providerId, model }),
  chooseModel: (botId: string, providerId: string, model: string) => req<{ ok: true; providerId: string; model: string }>('POST', `/bots/${botId}/model`, { providerId, model }),
  addProvider: (p: { preset?: string; name?: string; baseUrl?: string; key?: string }) => req<{ ok: true; id: string; keyStoredIn: string | null }>('POST', '/models/providers', p),
  removeProvider: (id: string) => req<{ ok: true }>('DELETE', `/models/providers/${encodeURIComponent(id)}`),
  useModel: (botId: string, p: { providerId: string; model: string }) => req<{ ok: true; providerId: string; model: string }>('POST', `/bots/${botId}/model`, p),
  settings: (botId: string) => req<BotSettingsBundle>('GET', `/bots/${botId}/settings`),
  updateBot: (botId: string, p: BotPatch) => req<{ bot: Bot }>('PATCH', `/bots/${botId}`, p),
  deleteBot: (botId: string) => req<{ ok: true }>('DELETE', `/bots/${botId}`),
  makePrimary: (botId: string) => req<{ ok: true }>('POST', `/bots/${botId}/primary`),
  fresh: (botId: string) => req<{ ok: true }>('POST', `/bots/${botId}/fresh`),

  deleteMemory: (id: string) => req<{ ok: true }>('DELETE', `/memories/${id}`),

  createSkill: (botId: string, s: Pick<Skill, 'name' | 'description' | 'body'>) => req<{ skill: Skill }>('POST', `/bots/${botId}/skills`, s),
  updateSkill: (id: string, s: Partial<Pick<Skill, 'name' | 'description' | 'body'>>) => req<{ skill: Skill }>('PATCH', `/skills/${id}`, s),
  deleteSkill: (id: string) => req<{ ok: true }>('DELETE', `/skills/${id}`),

  setRoutine: (id: string, enabled: boolean) => req<{ routine: Routine }>('PATCH', `/routines/${id}`, { enabled }),
  runRoutine: (id: string) => req<{ ok: true }>('POST', `/routines/${id}/run`),
  deleteRoutine: (id: string) => req<{ ok: true }>('DELETE', `/routines/${id}`),

  tasks: () => req<{ tasks: Task[] }>('GET', '/tasks'),
  botTasks: (botId: string) => req<{ tasks: Task[] }>('GET', `/bots/${botId}/tasks`),

  files: (botId: string, path = '', wake = false) => req<LibraryListing>('GET', `/bots/${botId}/files?path=${encodeURIComponent(path)}${wake ? '&wake=1' : ''}`),
  downloadFile: (botId: string, path: string) => req<{ url: string }>('POST', `/bots/${botId}/files/download`, { path }),

  computerDetails: () => req<ComputerDetails>('GET', '/computer/details'),
  wake: () => req<{ computer: ComputerState }>('POST', '/computer/ensure'),
  sleep: () => req<{ computer: ComputerState }>('POST', '/computer/suspend'),
  resetScreen: (botId: string) => req<{ ok: true }>('POST', `/bots/${botId}/screen/reset`),
  /** Tells the bot the person has stopped driving its screen. */
  handback: (botId: string) => req<{ ok: true }>('POST', `/bots/${botId}/handback`),

  engine: (botId: string) => req<{ engine: EngineInfo }>('GET', `/bots/${botId}/engine`),
  capabilities: (botId: string) => req<{ capabilities: HermesCapabilities }>('GET', `/bots/${botId}/capabilities`),
  setEngine: (botId: string, p: { provider?: string | null; model?: string | null }) => req<{ engine: EngineInfo }>('PATCH', `/bots/${botId}/engine`, p),
  /** Opens the provider's sign-in flow in a terminal on the bot's screen. */
  engineLogin: (botId: string, provider?: string) => req<{ ok: true }>('POST', `/bots/${botId}/engine/login`, provider ? { provider } : {}),
  restartEngine: (botId: string) => req<{ engine: EngineInfo }>('POST', `/bots/${botId}/engine/restart`),
  /** Stops the private screen the agent runs for itself, so its computer work shows on the screen in the app. */
  stopOwnScreen: (botId: string) => req<{ engine: EngineInfo }>('POST', `/bots/${botId}/engine/screen/stop`),

  policies: () => req<{ policies: { tool: string; mode: string }[] }>('GET', '/policies'),
  deletePolicy: (tool: string) => req<{ ok: true }>('DELETE', `/policies/${encodeURIComponent(tool)}`),

  connectedApps: () => req<{ connectedApps?: Toolkit[]; connected: string[] }>('GET', '/apps?limit=1'),
  logout: () => req<{ ok: true }>('POST', '/auth/logout'),
};

export interface NornirJob { role?: string; days?: string[]; at?: string; command: string; here?: boolean; next?: string; last_ran?: string; ok?: boolean | null; rc?: number | null; why?: string; invalid?: boolean }
export interface NornirDoor { machine: string; roles: string[]; clock: string; now: string; jobs: NornirJob[]; counts?: Record<string, number> }
export interface NornirMachine { name: string; via: 'local' | 'ssh'; status: 'ok' | 'silent'; reason?: string; roles: string[]; door?: NornirDoor }
export interface NornirReport { machines: NornirMachine[]; at: number }

export interface HallSeat { pane: string; agent: string; status: string; cwd: string }
export interface HallReport {
  seats: { status: 'ok' | 'silent'; reason?: string; rows: HallSeat[]; unread: number };
  arm: { status: 'held' | 'vacant' | 'silent'; reason?: string; holder?: Record<string, string> };
  lanes?: { status: 'ok' | 'silent'; reason?: string; count?: string; source?: string; rows: { lane: string; state: string; name: string; started: string; running: string }[] };
  models?: { status: 'ok' | 'silent'; reason?: string; providers: { provider: string; models: string }[] };
  at: number;
}
export const hallApi = { get: () => req<HallReport>('GET', '/hall') };

export interface Roster {
  figures: { figure: string; name: string; descriptor: string; crafts: string[]; model: string }[];
  projects: { id: string; name: string }[];
  models?: string[];
}
export const figuresApi = {
  roster: () => req<Roster>('GET', '/figures'),
  send: (o: { botId: string; figure: string; task: string; project: string; model: string }) => req<{ ok: true }>('POST', '/figures/send', o),
};

export interface HouseDoor { id: string; name: string; state: 'up' | 'down' | 'not-set-up' | 'unknown'; gives: string; detail: string; raise: string }
export interface DoorCheck { id: string; ok: boolean; answer: string; door: HouseDoor; at: number }
export const doorsApi = {
  get: () => req<{ doors: HouseDoor[]; at: number }>('GET', '/doors'),
  check: (id: string) => req<DoorCheck>('POST', `/doors/${encodeURIComponent(id)}/check`, {}),
};

export interface TodoReport { status: 'ok' | 'silent'; source: 'board' | 'file' | null; todos: { id: string; title: string; lane: string; due: string | null }[]; reason?: string; at: number }
export const todosApi = { get: () => req<TodoReport>('GET', '/todos') };

export interface Conversation { generation: number; current: boolean; messages: number; startedAt: number; lastAt: number; opening: string }
export interface ConversationHit { generation: number; current: boolean; seq: number; role: 'user' | 'assistant'; snippet: string; at: number }
export const conversationsApi = {
  thinking: (botId: string, off: boolean) => req<{ ok: true; off: boolean }>('PUT', `/conversations/${botId}/thinking`, { off }),
  exportUrl: (botId: string, generation: number) => `/api/conversations/${botId}/${generation}/export`,
  remember: (botId: string, generation: number) => req<{ ok: true; line: string }>('POST', `/conversations/${botId}/${generation}/remember`),
  list: (botId: string) => req<{ conversations: Conversation[] }>('GET', `/conversations/${botId}`),
  search: (botId: string, q: string) => req<{ hits: ConversationHit[] }>('GET', `/conversations/${botId}/search?q=${encodeURIComponent(q)}`),
  read: (botId: string, generation: number) => req<{ generation: number; rows: import('@shared/types').Row[] }>('GET', `/conversations/${botId}/${generation}`),
};

export const nornirApi = {
  get: async (fresh = false): Promise<NornirReport> => {
    const res = await fetch(`/api/nornir${fresh ? '?fresh=1' : ''}`, { credentials: 'include' });
    if (!res.ok) {
      let msg = res.statusText;
      try { msg = ((await res.json()) as { error?: string }).error ?? msg; } catch { /* not json */ }
      throw new ApiError(res.status, msg);
    }
    return res.json() as Promise<NornirReport>;
  },
};

/** The Library over the house (plan 259 §15.13): read-only, cut to what the signed-in person may read. */
export interface LibraryRoot { path: string; name: string; type: 'dir' | 'file'; realm?: string }
export interface LibraryShelf { id: string; label: string; about: string; roots: LibraryRoot[]; where: string[] }
export interface LibraryIndex { operator: boolean; realms: string[] | null; start: string | null; shelves: LibraryShelf[] }
export interface LibraryEntry { name: string; path: string; type: 'dir' | 'file'; size?: number; updated: string }
export interface LibraryHit { path: string; title: string; shelf: string; updated: string; snippet: string; in: 'title' | 'path' | 'text' }
export interface LibraryThread { id: string; title: string; state: string; updated_at: string | null; purpose: string | null; pr: { number: number; url: string; state: string; checks?: string } | null }
export interface LibraryPlan {
  path: string; number: number | null; title: string; status: string | null; changelog: string | null;
  plane: { state: 'live' | 'not-set' | 'down'; why?: string; threads: LibraryThread[] };
}
export interface LibraryConversationHit { path: string; agent: string; generation: number; current: boolean; role: 'user' | 'assistant'; snippet: string; at: number }
export interface LibraryFileView { path: string; name: string; shelf: string; size: number; updated: string; body: string; note?: string }
const q = (p: string) => encodeURIComponent(p);
export const libraryApi = {
  index: () => req<LibraryIndex>('GET', '/library'),
  list: (path: string) => req<{ path: string; entries: LibraryEntry[] }>('GET', `/library/list?path=${q(path)}`),
  file: (path: string) => req<LibraryFileView>('GET', `/library/file?path=${q(path)}`),
  plan: (path: string) => req<LibraryPlan>('GET', `/library/plan?path=${q(path)}`),
  search: (words: string) => req<{ hits: LibraryHit[]; scanned: number; total: number; partial: boolean; conversations: LibraryConversationHit[] }>('GET', `/library/search?q=${q(words)}`),
  resolve: (refs: string[], from: string) => req<{ found: Record<string, string> }>('POST', '/library/resolve', { refs, from }),
};

/** The plane (plan 259 §15.10), read through track B's contract; cut by place on the server. */
export type PlaneState = 'live' | 'not-set' | 'down';
export interface PlaneRoom {
  id: string; title: string; kind: string; place: string | null; project: string | null;
  schedule?: { human?: string } | null; paused: boolean; pause_reason: string | null; next_due_at: string | null;
  last_success_at: string | null; stale: boolean; consecutive_failures: number; open_threads: number; running_threads: number; seat?: string | null;
}
export interface PlaneNeed { id: string; kind: string; thread_id: string | null; room_id: string | null; sentence: string; since: string | null }
export interface PlaneThread {
  id: string; room_id: string | null; title: string; place: string | null; state: string; reason: string | null;
  verdict: { what: string; todo: string } | null; updated_at: string | null; purpose: string | null; progress: number | null;
  seat: string | null; activity: string | null; pr: { number: number; url: string; state?: string; checks?: string } | null;
  project?: string | null; pinned?: boolean; hidden?: boolean; children?: number; trigger?: string | null; summary?: string | null; active_at?: string | null;
  parent_id?: string | null; model?: string | null; queued?: number; later_succeeded?: boolean;
}
export const planeApi = {
  status: () => req<{ state: PlaneState; why?: string; version?: string | null }>('GET', '/plane/status'),
  rooms: () => req<{ state: PlaneState; why?: string; rooms: PlaneRoom[]; needs: PlaneNeed[]; needsWhy?: string }>('GET', '/plane/rooms'),
  threads: (words = '') => req<{ state: PlaneState; why?: string; threads: PlaneThread[] }>('GET', `/plane/threads${words ? `?q=${q(words)}` : ''}`),
  room: (id: string) => req<{ state: PlaneState; why?: string; room?: PlaneRoomDetail; threads?: PlaneThread[] }>('GET', `/plane/rooms/${q(id)}`),
  thread: (id: string) => req<{ state: PlaneState; why?: string; thread?: PlaneThreadDetail }>('GET', `/plane/threads/${q(id)}`),
  events: (id: string, after: number) => req<{ state: PlaneState; why?: string; events?: PlaneEvent[]; next?: number; thread?: PlaneThread }>('GET', `/plane/threads/${q(id)}/events?after=${after}`),
  roomAct: (id: string, verb: 'run' | 'pause' | 'resume') => req<PlaneReceipt>('POST', `/plane/rooms/${q(id)}/${verb}`, {}),
  threadAct: (id: string, verb: PlaneThreadVerb) => req<PlaneReceipt>('POST', `/plane/threads/${q(id)}/${verb}`, {}),
  reply: (id: string, text: string) => req<PlaneReceipt>('POST', `/plane/threads/${q(id)}/messages`, { text }),
};
export type PlaneThreadVerb = 'retry' | 'dismiss' | 'archive' | 'pin' | 'unpin' | 'hide' | 'unhide' | 'stop' | 'interrupt' | 'pause' | 'resume';
export interface PlaneReceipt { ok: boolean; message: string; thread_id?: string | null }
export interface PlaneEvent { seq: number; run_id: string | null; type: string; at: string; data: Record<string, any> & { summary?: string; text?: string; kind?: string } }
export interface PlaneRun {
  id: string; state: string; attempt: number; started_at: string | null; ended_at: string | null; lane: string | null; harness: string | null;
  model: string | null; seat: string | null; exit_code: number | null; outcome: string | null; tokens_in: number | null; tokens_out: number | null;
}
export interface PlaneThreadDetail extends PlaneThread {
  parent_id?: string | null;
  model?: string | null; started_at?: string | null; ended_at?: string | null; scheduled_for?: string | null;
  runs: PlaneRun[]; proofs: { name: string; ok: boolean; detail?: string }[]; events: PlaneEvent[]; events_next: number;
  queue?: { id: string; text: string; by?: string; state: string }[];
  tree?: { parent: PlaneThread | null; children: PlaneThread[] }; actions: string[];
}
export interface PlaneRoomDetail extends PlaneRoom {
  prompt?: string | null; prompt_path?: string | null; command?: string | null; model?: string | null; timeout?: number | null;
  writer_detail?: { id: string; record?: string; proofs?: string[] } | null; needs?: string[];
}

/** The fleet board (plan 419 parts 7 and 8): Ymir's `bin/fleet/room.sh board --json`, and `bin/fleet/tell-all.sh`. */
export interface FleetGpu { name: string; use_pct: number | null; mem_used_mb: number | null; mem_total_mb: number | null; temp_c: number | null }
export interface FleetAgent { pid: number; harness: string; kind: 'cloudroom' | 'ymir' | 'other'; thread: string | null; cwd: string | null; rss_mb: number | null }
export interface FleetMachine {
  host: string; here: boolean; reachable: boolean; error: string | null;
  state: 'room' | 'hold' | 'unknown'; reasons: string[]; heavy_state: 'room' | 'hold' | 'unknown'; heavy_reasons: string[];
  unmeasured: string[]; budget: number | null; budget_source: string; agents_total: number | null; workers: number | null; slots_left: number | null;
  measured_at?: string; cores?: number; load?: { '1m': number; '5m': number; '15m': number } | null; temp_c?: number | null;
  memory?: { total_mb: number | null; available_mb: number | null; available_pct?: number } | null;
  swap?: { total_mb: number | null; free_mb: number | null; used_pct?: number } | null;
  disk?: Record<string, { free_gb: number; used_pct: number } | null>; gpus?: FleetGpu[];
  agents?: { total: number; by_kind: Record<'cloudroom' | 'ymir' | 'other', number>; list: FleetAgent[] } | null;
}
export interface FleetClaim {
  key: string; role: string; state: 'held' | 'stale' | 'done' | 'released'; seat: string | null; machine: string | null;
  errand: string | null; agent: string | null; thread: string | null; project: string | null; repo: string | null; branch: string | null;
  task: string | null; progress: string | null; pct: string | null; waiting: string | null; pr: string | null;
  started: string | null; heartbeat: string | null; updated: string | null; finished: string | null; age_s: number | null;
}
export interface FleetBoard { generated_at: string; from: string; machines: FleetMachine[]; claims: FleetClaim[]; stale_hidden?: number; at: number }
export type FleetVerb = 'stop' | 'pause' | 'resume' | 'report' | 'say';
export interface FleetTellTarget { machine: string; kind: 'herdr' | 'cloudroom' | 'arm' | 'machine'; target: string; road: string; result: string; detail: string | null }
export interface FleetTellReport { verb: FleetVerb; text: string; machine: string | null; dry_run: boolean; targets: FleetTellTarget[] }
export const fleetBoardApi = {
  get: (fresh = false) => req<FleetBoard>('GET', `/fleet-board${fresh ? '?fresh=1' : ''}`),
  tell: (o: { verb: FleetVerb; text?: string; machine?: string; dryRun?: boolean }) => req<FleetTellReport>('POST', '/fleet-board/tell', o),
};

/** Your calls: every open decision only the operator can make, read from the home (server/src/calls.ts). */
export interface Call {
  id: string; kind: 'call' | 'register' | 'decision' | 'section'; question: string; options: string[];
  recommend: string; blocks: string; source: string; where: string; machine: string;
}
export interface CallAnswered { id: string; answer: string; written: string[]; shipped: boolean; shipNote: string; woke: boolean; wakeNote: string }
export const callsApi = {
  get: () => req<{ calls: Call[]; unread: string[]; at: number }>('GET', '/calls'),
  answer: (id: string, answer: string) => req<CallAnswered>('POST', '/calls/answer', { id, answer }),
};

/** Meetings (plan 427): Ymir's `systems/snotra/services/vexa/meetings.sh`, the operator's alone. */
export interface Meeting { id: string; workspace: string; title: string; date: string; platform: string; source: string; classification: string; has_transcript: boolean; bot: boolean }
export interface MeetingList { engine: { ok: boolean; why: string }; meetings: Meeting[] }
export interface MeetingDetail extends Meeting { transcript: string; live: string[]; status: string; why: string }
export const meetingsApi = {
  get: () => req<MeetingList>('GET', '/meetings'),
  show: (id: string) => req<MeetingDetail>('GET', `/meetings/${encodeURIComponent(id)}`),
  send: (o: { url: string; title?: string; confidential?: boolean }) => req<Meeting>('POST', '/meetings/send', o),
  stop: (id: string) => req<Meeting>('POST', `/meetings/${encodeURIComponent(id)}/stop`, {}),
};
