/** The Docs and Artifacts door (plan 452): documents the person and an agent edit together, and the artifacts beside the chat. */
export type DocKind = 'markdown' | 'html' | 'svg' | 'mermaid' | 'react' | 'code';
export interface VersionMeta { n: number; note: string; by: string; at: number; from: number; removed: number; inserted: number }
export interface DocItem { id: string; kind: DocKind; title: string; lang: string | null; sourcePath: string | null; head: number; savedAt: number | null; updatedAt: number }
export interface DocView extends DocItem { body: string; versions: VersionMeta[] }

export class DocsError extends Error { constructor(public status: number, message: string) { super(message); } }

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/docs${path}`, {
    method, credentials: 'include',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = ((await res.json()) as { error?: string }).error ?? msg; } catch { /* not json */ }
    throw new DocsError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

export const docsApi = {
  list: () => req<{ docs: DocItem[]; kinds: DocKind[] }>('GET', ''),
  create: (title: string, kind: DocKind, body = '') => req<DocView>('POST', '', { title, kind, body }),
  openPath: (path: string) => req<DocView>('POST', '/open', { path }),
  get: (id: string) => req<DocView>('GET', `/${id}`),
  version: (id: string, n: number) => req<{ n: number; body: string }>('GET', `/${id}/version/${n}`),
  /** The person typing: a run of keystrokes is one version (the server merges them). */
  type: (id: string, body: string) => req<{ doc: DocView; version: VersionMeta }>('POST', `/${id}/edit`, { body, coalesce: true }),
  undo: (id: string, expect?: number) => req<DocView>('POST', `/${id}/undo`, { expect }),
  restore: (id: string, n: number) => req<DocView>('POST', `/${id}/restore`, { n }),
  save: (id: string) => req<{ path: string; saved: true; line: string | null; note: string }>('POST', `/${id}/save`, {}),
  rename: (id: string, title: string) => req<DocView>('PATCH', `/${id}`, { title }),
  close: (id: string) => fetch(`/api/docs/${id}`, { method: 'DELETE', credentials: 'include' }).then((r) => { if (!r.ok) throw new DocsError(r.status, r.statusText); }),
  kvGet: (id: string, key: string, shared: boolean) => fetch(`/api/docs/${id}/kv?key=${encodeURIComponent(key)}&scope=${shared ? 'shared' : 'personal'}`, { credentials: 'include' })
    .then(async (r) => (r.status === 404 ? null : r.ok ? ((await r.json()) as { value: string }).value : Promise.reject(new DocsError(r.status, r.statusText)))),
  kvSet: (id: string, key: string, value: string, shared: boolean) => req<{ ok: true }>('PUT', `/${id}/kv`, { key, value, scope: shared ? 'shared' : 'personal' }),
  kvDelete: (id: string, key: string, shared: boolean) => fetch(`/api/docs/${id}/kv?key=${encodeURIComponent(key)}&scope=${shared ? 'shared' : 'personal'}`, { method: 'DELETE', credentials: 'include' }).then(() => ({ ok: true })),
  kvList: (id: string, prefix: string, shared: boolean) => req<{ keys: string[] }>('GET', `/${id}/kv?prefix=${encodeURIComponent(prefix)}&scope=${shared ? 'shared' : 'personal'}`).then((r) => r.keys),
  ask: (id: string, prompt: string) => req<{ text: string }>('POST', `/${id}/ask`, { prompt }).then((r) => r.text),
};
