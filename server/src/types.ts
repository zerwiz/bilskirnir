// Shared API contract between server and web (web imports these as types only).

export type AvatarShape =
  | 'blob' | 'pebble' | 'bean' | 'egg' | 'squircle' | 'tablet' | 'capsule' | 'cylinder' | 'hex'
  | 'gem' | 'crystal' | 'wedge' | 'shield' | 'dome' | 'arch' | 'cloud' | 'teardrop' | 'leaf'
  | 'square' | 'sparkle' | 'clover' | 'flower' | 'heart' | 'house' | 'star'
  // the house's own (plan 275, 2026-11-13): the Ymir mark, and fourteen figures of the lore
  | 'ymir' | 'huginn' | 'fenrir' | 'jormungandr' | 'sleipnir' | 'ratatoskr' | 'hraesvelgr' | 'heidrun'
  | 'eikthyrnir' | 'gullinbursti' | 'mjolnir' | 'gungnir' | 'skidbladnir' | 'sol' | 'mani'
  // the house's agents, one each (2026-11-22)
  | 'sindri' | 'volundr' | 'brokk' | 'bragi' | 'forseti' | 'modgud' | 'mimir' | 'muninn' | 'kvasir' | 'saga' | 'snotra' | 'skirnir' | 'syn' | 'tyr' | 'vidarr' | 'urdh' | 'vor' | 'eir' | 'groa' | 'galdr' | 'hnoss' | 'jord' | 'frigg' | 'andhrimnir' | 'nanna';

export type AvatarColor =
  | 'black' | 'brown' | 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'violet' | 'magenta' | 'gray';

export interface User { id: string; email: string; name: string; avatarUrl: string | null }

export interface Bot {
  id: string;
  name: string;
  label: string;
  description: string;
  instructions: string;
  avatarShape: AvatarShape;
  avatarColor: AvatarColor;
  mode: 'personal' | 'teammate';
  isPrimary: boolean;
  /** The Hermes toolsets this agent holds. */
  tools: string[];
  /** False for the agent whose engine the hall does not write. */
  toolsEditable: boolean;
  /** 'room' = group chat (members answer instead of the bot itself). */
  kind?: 'agent' | 'room';
  pinned: boolean;
  effort: 'low' | 'medium' | 'high' | 'xhigh';
  /** Thinking is switched off for the conversation that is open now. */
  thinkingOff: boolean;
  /** Voice chat settings: xAI voice id, speed multiplier (0.7–1.5), BCP-47 language or 'auto'. */
  voice: string;
  voiceSpeed: number;
  voiceLanguage: string;
  /** Hermes engine: model id and provider for this bot; null = the engine's default. */
  model: string | null;
  provider: string | null;
  generation: number;
  unread: number;
  lastPreview: string | null;
  lastActivityAt: number;
  createdAt: number;
}

/** A transcript row. `seq` orders rows; `updatedSeq` is a per-bot revision counter (rows are rewritten while streaming). */
export interface Row {
  botId: string;
  generation: number;
  seq: number;
  updatedSeq: number;
  kind: RowKind;
  body: RowBody;
  createdAt: number;
}

export type RowKind = 'message' | 'tool-call' | 'card' | 'event' | 'notice';

export type RowBody =
  | MessageBody
  | ToolCallBody
  | CardBody
  | EventBody
  | NoticeBody;

export interface MessageBody {
  type: 'message';
  role: 'user' | 'assistant';
  text: string;
  streaming?: boolean;
  /** Set when a message came from another bot, a routine or a voice call rather than the user typing. */
  from?: { kind: 'bot' | 'routine' | 'voice'; id: string; name: string };
  citations?: { url: string; title?: string }[];
  /** He liked this answer (plan 275, 2026-11-13); the agent is told which answers he liked. */
  liked?: boolean;
}

export interface ToolCallBody {
  type: 'tool-call';
  callId: string;
  name: string;
  /** Human phrase, e.g. "Clicking on screen". */
  label: string;
  status: 'running' | 'done' | 'error' | 'awaiting-approval' | 'denied';
  args?: unknown;
  summary?: string;
  /** Data URL thumbnail for computer actions. */
  screenshot?: string;
}

export type CardBody =
  | {
      type: 'card';
      card: 'approval';
      approvalId: string;
      /** Asked every time: the card offers no "always allow". */
      once?: boolean;
      title: string;
      detail: string;
      tool: string;
      toolkit?: string;
      toolkitName?: string;
      logo?: string;
      args: unknown;
      status: 'pending' | 'allowed' | 'always' | 'denied' | 'expired';
    }
  | {
      type: 'card';
      card: 'question';
      question: string;
      options: string[];
      status: 'pending' | 'answered' | 'dismissed';
      answer?: string;
    }
  | {
      type: 'card';
      card: 'connect';
      toolkit: string;
      toolkitName: string;
      logo?: string;
      reason: string;
      status: 'pending' | 'connected' | 'skipped';
    }
  | {
      type: 'card';
      card: 'draft';
      channel: 'email' | 'slack' | 'message' | 'post';
      to: string;
      subject?: string;
      text: string;
      /** The card's id: an approval's id for a connected app's draft, a draft id (drf_…) for the house's draft block. */
      approvalId: string;
      /** pending: waiting on him · edited: his words went back to the agent · handed: given to the letters gate. */
      status: 'pending' | 'sent' | 'discarded' | 'edited' | 'handed';
      /** The house's own draft block (plan 259 track D): editable, sent only through the letters gate. */
      house?: boolean;
      /** What the letters gate said when the draft was handed, or why it was not. */
      gate?: string;
    };

export interface EventBody {
  type: 'event';
  event: 'routine-created' | 'routine-updated' | 'routine-run' | 'task-changed' | 'bot-message' | 'conversation-cleared' | 'computer' | 'voice-call';
  text: string;
  ref?: string;
  /** voice-call only: the call record (set on the end-of-call row). */
  call?: VoiceCallRecord;
}

export interface VoiceCallRecord {
  id: string;
  phase: 'started' | 'ended';
  durationMs?: number;
  summary?: string;
  transcript?: { role: 'user' | 'assistant'; text: string }[];
  tasks?: string[];
}

export interface VoiceOption { id: string; name: string; gender?: string }

export interface NoticeBody { type: 'notice'; text: string; tone?: 'info' | 'warn' | 'error' }

export type ActivityKind =
  | 'thinking' | 'working' | 'searching_web' | 'reading_web' | 'browsing_web' | 'on_its_computer'
  | 'running_commands' | 'waiting_on_command' | 'messaging_named' | 'connecting_service'
  | 'waiting_for_you' | 'drafting_file' | 'remembering';

export interface LiveState {
  botId: string;
  isRunning: boolean;
  activity: { kind: ActivityKind; detail?: string; since: number } | null;
  awaiting: { reason: string; since: number } | null;
  startedAt: number | null;
  /** Short line from the model's live reasoning, shown next to "Thinking". */
  caption?: string | null;
  /** Tool calls made so far in the current turn. */
  steps?: number;
}

export interface Routine {
  id: string; botId: string; name: string; prompt: string; schedule: string; timezone: string;
  enabled: boolean; nextRunAt: number | null; lastRunAt: number | null; description: string;
}

export interface Task { id: string; botId: string; title: string; state: 'working' | 'needs_input' | 'done'; note: string; updatedAt: number }

export interface Memory { id: string; botId: string; text: string; createdAt: number; source?: 'chat' | 'learned' }

export interface Skill { id: string; botId: string; name: string; description: string; body: string; createdAt: number; updatedAt: number }

export interface LibraryFile { name: string; size: number; modifiedAt: number; isDir: boolean }

export interface ComputerState {
  status: 'absent' | 'creating' | 'starting' | 'running' | 'suspending' | 'suspended' | 'resuming' | 'error' | 'stopped';
  orgoId: string | null;
  error: string | null;
  /** One screen per bot on the shared computer. width/height are the screen's pixel size. */
  screens: { botId: string; screenId: string; width?: number; height?: number }[];
  /** How many bots can have their own screen at once. */
  maxScreens?: number;
}

/** A model provider Hermes can use (subscription sign-in or API key). */
export interface EngineProvider {
  id: string;
  name: string;
  kind: 'subscription' | 'api_key';
  connected: boolean;
  /** Suggested model ids for this provider. */
  models: string[];
}

/** What a pi engine's open conversation is doing (plan 259 §15.7). */
export interface PiEngineStatus {
  running: boolean;
  pid: number | null;
  /** Resident memory of the conversation's pi, in MB. */
  rssMb: number | null;
  /** When it stops for quiet, if nothing more is said. */
  stopsAt: number | null;
  /** provider/model the running pi is on. */
  model: string | null;
  lastStop: { at: number; reason: string } | null;
}

/** The engine that runs one bot: a Hermes agent, or pi. */
export interface EngineInfo {
  botId: string;
  /** Which engine runs this bot's chat. */
  engine: 'hermes' | 'pi';
  /** Only for a pi bot. */
  pi?: PiEngineStatus;
  /** Hermes profile name ('default' for the primary bot). */
  profile: string;
  status: 'ready' | 'starting' | 'stopped' | 'error';
  error: string | null;
  model: string | null;
  provider: string | null;
  version: string | null;
  providers: EngineProvider[];
  /** Hermes is running a private screen of its own for this agent, so its computer work is not on the screen the app shows. */
  ownScreen: boolean;
  /** The bot's own Hermes settings, read from its Hermes home (plan 421 part 4). Absent for a pi bot. */
  hermes?: HermesSettings | null;
  /** Something the hall did or found on its own, said once in the panel (e.g. a port held by another program). */
  notice?: string | null;
}

/** A model as a Hermes config names it. `baseUrl` is cut to scheme, host and path: never a key or a token. */
export interface HermesModelRef { model: string; provider: string | null; baseUrl: string | null }

/** What a bot's Hermes config.yaml says it runs on (plan 421 part 4). */
export interface HermesSettings {
  /** False when the bot has no Hermes config to read. */
  found: boolean;
  model: string | null;
  provider: string | null;
  baseUrl: string | null;
  fallback: HermesModelRef | null;
}

/** One MCP server of a bot's Hermes (plan 421 part 4b). No address, command, header or env value. */
export interface HermesMcpServer {
  name: string;
  enabled: boolean;
  /** A program Hermes starts, or a door it reaches over HTTP. */
  transport: 'program' | 'http';
  status: 'connected' | 'failing' | 'off' | 'not-running' | 'unknown';
  /** How many tools it gave, last time it connected. */
  tools: number | null;
  /** Why it is failing, in safe words. */
  note?: string;
}

/** What a bot's Hermes can use, read-only (plan 421 part 4b). */
export interface HermesCapabilities {
  engine: 'hermes' | 'pi' | 'none';
  found: boolean;
  /** The bot's own gateway answered. */
  running: boolean;
  /** Where the toolsets and skills came from: the running gateway, or the config and files beside it. */
  source: 'gateway' | 'config';
  mcp: HermesMcpServer[];
  toolsets: { name: string; enabled: boolean; tools: number | null }[];
  skills: { name: string; category: string | null; enabled: boolean }[];
  notice?: string | null;
}

export interface Toolkit {
  slug: string; name: string; logo?: string; description?: string; categories: string[];
  managedAuth: boolean; noAuth: boolean; connected: boolean;
}

/** Server-sent events on GET /api/events */
export type ServerEvent =
  | { type: 'hello'; serverTime: number }
  | { type: 'rows'; botId: string; generation: number; rows: Row[] }
  | { type: 'cleared'; botId: string; generation: number }
  | { type: 'live'; state: LiveState }
  | { type: 'roster' }
  | { type: 'bot'; bot: Bot }
  | { type: 'computer'; state: ComputerState }
  | { type: 'routines'; botId: string }
  | { type: 'tasks'; botId: string }
  /** The agent's hands saw something new (a browser page, a screen): the Preview tab reloads. */
  | { type: 'hands'; botId: string }
  /** Vár's computer use: whether it is on, busy, waiting for a yes, and what it is drawing. */
  | { type: 'skydive'; botId: string; on: boolean; busy: boolean; asking: boolean; ask: string; marks: unknown[] }
  | { type: 'memories'; botId: string }
  | { type: 'connections' }
  /** A document or artifact changed (plan 452): created, edited, undone, saved, renamed or closed. */
  | { type: 'doc'; action: 'created' | 'edited' | 'undone' | 'saved' | 'renamed' | 'closed'; id: string; head?: number; from?: number; removed?: number; inserted?: number; note?: string; by?: string; title?: string; kind?: string; path?: string }
  | { type: 'ping' };
