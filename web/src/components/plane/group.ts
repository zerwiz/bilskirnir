import type { PlaneThread } from '../../lib/configApi';

/** A group of the list: Pinned first, then each project, newest first; inside, each thread with its sub-threads under it. */
export interface ThreadGroup { key: string; label: string; rows: { t: PlaneThread; depth: number }[]; newest: string }

export function groupThreads(list: PlaneThread[]): ThreadGroup[] {
  const ids = new Set(list.map((t) => t.id));
  const kids = new Map<string, PlaneThread[]>();
  for (const t of list) if (t.parent_id && ids.has(t.parent_id)) kids.set(t.parent_id, [...(kids.get(t.parent_id) ?? []), t]);
  const newestFirst = (a: PlaneThread, b: PlaneThread) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '');
  const tree = (t: PlaneThread, depth: number, out: { t: PlaneThread; depth: number }[], seen: Set<string>) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    out.push({ t, depth });
    for (const c of (kids.get(t.id) ?? []).sort(newestFirst)) tree(c, Math.min(depth + 1, 3), out, seen);
  };
  const roots = list.filter((t) => !(t.parent_id && ids.has(t.parent_id))).sort(newestFirst);
  const groups = new Map<string, ThreadGroup>();
  const seen = new Set<string>();
  // a thread whose parents loop back to it has no root above it: it is drawn as a root, so no thread is ever lost
  const looped = list.filter((t) => !roots.includes(t)).sort(newestFirst);
  for (const t of [...roots, ...looped]) {
    if (seen.has(t.id)) continue;
    const key = t.pinned ? '\u0000pinned' : `p:${t.project ?? ''}`;
    const label = t.pinned ? 'Pinned' : t.project ?? 'No project';
    if (!groups.has(key)) groups.set(key, { key, label, rows: [], newest: t.updated_at ?? '' });
    tree(t, 0, groups.get(key)!.rows, seen);
  }
  return [...groups.values()].sort((a, b) =>
    Number(b.key === '\u0000pinned') - Number(a.key === '\u0000pinned') || Number(a.key === 'p:') - Number(b.key === 'p:') || b.newest.localeCompare(a.newest));
}
