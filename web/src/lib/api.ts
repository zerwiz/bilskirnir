import type { SkydiveView } from '../store';
import type { Bot, ComputerState, LiveState, Routine, Row, Toolkit, User } from '@shared/types';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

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
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export interface AppsResponse { apps: Toolkit[]; connected: string[]; categories: string[]; total: number }

export interface RoomMember { id: string; name: string; label: string; avatarShape: string; avatarColor: string }

export const api = {
  me: () => req<{ user: User | null; devLogin: boolean; hall?: boolean; hallRefused?: string | null; googleLogin?: boolean }>('GET', '/auth/me'),
  devLogin: (email: string, name?: string) => req<{ ok: true }>('POST', '/auth/dev', { email, name }),
  logout: () => req<{ ok: true }>('POST', '/auth/logout'),

  bots: () => req<{ bots: Bot[]; live: LiveState[] }>('GET', '/bots'),
  createBot: (b: Pick<Bot, 'name' | 'avatarShape' | 'avatarColor' | 'mode'>) => req<{ bot: Bot }>('POST', '/bots', b),
  markRead: (id: string) => req<{ ok: true }>('POST', `/bots/${id}/read`),
  rows: (id: string) => req<{ generation: number; rows: Row[] }>('GET', `/bots/${id}/rows`),
  send: (id: string, text: string) => req<{ row: Row }>('POST', `/bots/${id}/messages`, { text }),
  interrupt: (id: string) => req<{ ok: true }>('POST', `/bots/${id}/interrupt`),
  fresh: (id: string) => req<{ ok: true }>('POST', `/bots/${id}/fresh`),

  approve: (approvalId: string, decision: 'allow' | 'always' | 'deny') => req<{ ok: true }>('POST', `/approvals/${approvalId}`, { decision }),
  // the house's draft block (plan 259 track D): his edit back to the agent, the letters gate, or closed unsent
  draftEdit: (botId: string, seq: number, d: { text: string; subject?: string; to?: string }) => req<{ ok: true }>('POST', `/hands/drafts/${botId}/${seq}/edit`, d),
  draftHand: (botId: string, seq: number, d: { text: string; subject?: string; to?: string }) => req<{ ok: boolean; said: string }>('POST', `/hands/drafts/${botId}/${seq}/hand`, d),
  /** A path named in a reply, as the Files tab shows it (plan 259 track D, item 6). */
  handsFile: (botId: string, path: string) => req<HandsFile>('GET', `/hands/file?bot=${encodeURIComponent(botId)}&path=${encodeURIComponent(path)}`),
  handsPreview: (botId: string) => req<HandsPreview>('GET', `/hands/preview?bot=${encodeURIComponent(botId)}`),
  handsUngrant: (botId: string, site: string) => req<{ ok: boolean }>('DELETE', `/hands/grants/${botId}/browser-signed-in/${encodeURIComponent(site)}`),
  handsTakeBackDesktop: (botId: string) => req<{ ok: boolean; taken: boolean; said: string }>('DELETE', `/hands/grants/${botId}/desktop`),
  draftDiscard: (botId: string, seq: number) => req<{ ok: true }>('POST', `/hands/drafts/${botId}/${seq}/discard`),
  answer: (id: string, seq: number, answer: string) => req<{ ok: true }>('POST', `/bots/${id}/cards/${seq}/answer`, { answer }),
  dismiss: (id: string, seq: number) => req<{ ok: true }>('POST', `/bots/${id}/cards/${seq}/dismiss`),

  routines: (id: string) => req<{ routines: Routine[] }>('GET', `/bots/${id}/routines`),
  setRoutine: (rid: string, enabled: boolean) => req<{ routine: Routine }>('PATCH', `/routines/${rid}`, { enabled }),

  computer: () => req<{ computer: ComputerState }>('GET', '/computer'),
  skydiveAnswer: (botId: string, yes: boolean) => req<{ output: string }>('POST', `/bots/${botId}/skydive/answer`, { yes }),
  skydiveStop: (botId: string) => req<SkydiveView>('POST', `/bots/${botId}/skydive/stop`),
  screenEditable: (botId: string) => req<{ editable: boolean }>('GET', `/bots/${botId}/screen/editable`),
  ensureComputer: () => req<{ computer: ComputerState }>('POST', '/computer/ensure'),

  apps: (search = '', category = '') => req<AppsResponse>('GET', `/apps?search=${encodeURIComponent(search)}&category=${encodeURIComponent(category)}`),
  connect: (slug: string, botId?: string, seq?: number) => req<{ redirectUrl: string }>('POST', `/apps/${slug}/connect`, { botId, seq }),
  disconnect: (slug: string) => req<{ ok: true }>('DELETE', `/apps/${slug}`),

  roomMembers: (id: string) => req<{ members: RoomMember[] }>('GET', `/rooms/${id}/members`),
  setRoomMembers: (id: string, botIds: string[]) => req<{ ok: true; members: string[] }>('PUT', `/rooms/${id}/members`, { botIds }),
  createRoom: (name: string, botIds: string[]) => req<{ id: string }>('POST', '/rooms', { name, botIds }),
};

/** Open a Composio redirect in a centered popup. */
export function openPopup(url: string) {
  const w = 520, h = 680;
  const left = window.screenX + (window.outerWidth - w) / 2;
  const top = window.screenY + (window.outerHeight - h) / 2;
  return window.open(url, 'grokbot-connect', `width=${w},height=${h},left=${left},top=${top}`);
}

export interface HandsFile {
  path: string;
  where?: 'shelf' | 'home' | 'hands';
  state: 'ok' | 'refused' | 'missing' | 'down';
  kind?: 'text' | 'markdown' | 'image' | 'binary';
  size?: number;
  body?: string;
  src?: string;
  note?: string;
  error?: string;
}

export interface HandsStep { n: number; action: string; target: string; ok: boolean; at: number; said?: string }
export interface HandsPreview {
  state: 'none' | 'live' | 'closed';
  kind?: 'browser' | 'desktop';
  url?: string;
  title?: string;
  at?: number;
  shot?: string | null;
  signedIn?: boolean;
  steps?: HandsStep[];
  error?: string;
  signedInOn: string[];
  /** held: this agent holds his keyboard and mouse now; refused: why this machine cannot be driven (last doctor). */
  desktop?: { held: boolean; refused?: string };
}
