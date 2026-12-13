import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { HermesCapabilities, HermesMcpServer, HermesModelRef, HermesSettings } from './types.js';

/**
 * A bot's own Hermes settings, read from its Hermes home (plan 421 part 4): the model it runs on, through which provider,
 * and what it falls back to; and its capabilities (part 4b): its MCP servers, toolsets and skills.
 *
 * Read-only, and never a secret: no key, no header, no env value, no command line and no address with a token in it
 * reaches the page. An address is cut to its scheme, host and path.
 */

function readYaml(file: string): any {
  try { return YAML.parse(fs.readFileSync(file, 'utf8')) ?? {}; } catch { return null; }
}

/** scheme://host[:port]/path — no user, no password, no query, no fragment. */
export function safeUrl(u: unknown): string | null {
  if (typeof u !== 'string' || !u.trim()) return null;
  try {
    const x = new URL(u.trim());
    if (x.protocol !== 'http:' && x.protocol !== 'https:') return null;
    return `${x.protocol}//${x.host}${x.pathname}`.replace(/\/+$/, '');
  } catch { return null; }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Hermes writes the model as a name, or as a block: { default | name | model, provider, base_url }. */
function modelRef(m: any): HermesModelRef | null {
  if (typeof m === 'string') return str(m) ? { model: m.trim(), provider: null, baseUrl: null } : null;
  if (!m || typeof m !== 'object') return null;
  const model = str(m.default) ?? str(m.name) ?? str(m.model);
  if (!model) return null;
  return { model, provider: str(m.provider), baseUrl: safeUrl(m.base_url ?? m.baseUrl) };
}

/** The model, provider and fallback named in `<home>/config.yaml`. */
export function readHermesSettings(home: string): HermesSettings {
  const cfg = readYaml(path.join(home, 'config.yaml'));
  if (!cfg) return { found: false, model: null, provider: null, baseUrl: null, fallback: null };
  const now = modelRef(cfg.model);
  const fb = Array.isArray(cfg.fallback_providers) && cfg.fallback_providers.length ? modelRef(cfg.fallback_providers[0]) : modelRef(cfg.fallback_model);
  return { found: true, model: now?.model ?? null, provider: now?.provider ?? null, baseUrl: now?.baseUrl ?? null, fallback: fb };
}

// ---------- capabilities ----------

/** Words from a log line, made safe to show: no address, nothing that looks like a key, short. */
function safeNote(s: string): string {
  return s.replace(/https?:\/\/\S+/g, '<address>').replace(/[A-Za-z0-9_\-]{28,}/g, '…').replace(/\s+/g, ' ').trim().slice(0, 140);
}

/** The last `bytes` of a file (a log can be large). */
function tail(file: string, bytes = 512 * 1024): string {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      const len = Math.min(size, bytes);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      return buf.toString('utf8');
    } finally { fs.closeSync(fd); }
  } catch { return ''; }
}

/** Each MCP server's last word in the agent's log: registered N tools, or failed (and why). */
function mcpEvents(home: string): Map<string, { ok: boolean; tools?: number; note?: string }> {
  const out = new Map<string, { ok: boolean; tools?: number; note?: string }>();
  const text = tail(path.join(home, 'logs', 'agent.log'));
  for (const line of text.split('\n')) {
    const m = /MCP server '([^']+)'(.*)$/.exec(line);
    if (!m) continue;
    const rest = m[2];
    const reg = /registered (\d+) tool/.exec(rest);
    if (reg) { out.set(m[1], { ok: true, tools: Number(reg[1]) }); continue; }
    if (/fail|error|parking|degraded|refused|timed? ?out|could not|unable/i.test(rest)) {
      out.set(m[1], { ok: false, note: safeNote(rest.replace(/^[\s:(]*\([^)]*\)\s*:?\s*/, '')) });
    } else if (/reconnected|→ connected/i.test(rest)) {
      const prev = out.get(m[1]);
      out.set(m[1], { ok: true, tools: prev?.tools });
    }
  }
  return out;
}

/** Last known tool count per MCP server, from Hermes' own schema cache. */
function mcpToolCounts(home: string): Record<string, number> {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(home, 'cache', 'mcp_schema_cache.json'), 'utf8'));
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries<any>(d ?? {})) {
      const n = typeof v?.tools === 'number' ? v.tools : Array.isArray(v?.tools) ? v.tools.length : null;
      if (n !== null) out[k] = n;
    }
    return out;
  } catch { return {}; }
}

/** The skills on disk: every SKILL.md under the home's skills folder (and the config's external folders), by name. */
function diskSkills(home: string, cfg: any): { name: string; category: string | null }[] {
  const roots = [path.join(home, 'skills')];
  const ext = cfg?.skills?.external_dirs;
  if (Array.isArray(ext)) for (const d of ext) if (typeof d === 'string') roots.push(d);
  const seen = new Map<string, { name: string; category: string | null }>();
  const walk = (root: string, dir: string, depth: number) => {
    let ents: fs.Dirent[] = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (ents.some((e) => e.name === 'SKILL.md')) {
      let name = path.basename(dir);
      try {
        const head = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8').slice(0, 2000);
        const fm = /^---\n([\s\S]*?)\n---/.exec(head);
        const n = fm ? /^name:\s*["']?([^"'\n]+)["']?\s*$/m.exec(fm[1]) : null;
        if (n) name = n[1].trim();
      } catch { /* the folder's name */ }
      const rel = path.relative(root, dir).split(path.sep);
      if (!seen.has(name)) seen.set(name, { name, category: rel.length > 1 ? rel[0] : null });
      return;
    }
    if (depth >= 4) return;
    for (const e of ents) if ((e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.') && e.name !== 'node_modules') walk(root, path.join(dir, e.name), depth + 1);
  };
  for (const r of roots) walk(r, r, 0);
  return [...seen.values()];
}

async function liveJson(url: string, key: string, p: string): Promise<any | null> {
  try {
    const r = await fetch(`${url}${p}`, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(5000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/**
 * What a bot's Hermes can use: its MCP servers (connected or failing, how many tools), its toolsets and its skills. The
 * config and the files Hermes keeps beside it are the record; when the bot's own gateway is up (`live`), its answer on
 * toolsets and skills is used instead.
 */
export async function readCapabilities(home: string, live: { url: string; key: string } | null): Promise<Omit<HermesCapabilities, 'engine' | 'notice'>> {
  const cfg = readYaml(path.join(home, 'config.yaml')) ?? {};
  const events = mcpEvents(home);
  const counts = mcpToolCounts(home);
  const running = !!live;
  const mcp: HermesMcpServer[] = Object.entries<any>(cfg.mcp_servers ?? {}).map(([name, v]): HermesMcpServer => {
    const enabled = v?.enabled !== false;
    const ev = events.get(name);
    const tools = ev?.tools ?? counts[name] ?? null;
    const status: HermesMcpServer['status'] = !enabled ? 'off' : !running ? 'not-running' : !ev ? 'unknown' : ev.ok ? 'connected' : 'failing';
    return { name, enabled, transport: v?.command ? 'program' : 'http', status, tools, ...(status === 'failing' && ev?.note ? { note: ev.note } : {}) };
  }).sort((a, b) => a.name.localeCompare(b.name));

  // toolsets: the gateway's own list when it answers (enabled, and how many tools each), else the config's names
  let toolsets: HermesCapabilities['toolsets'] = [];
  const lt = live ? await liveJson(live.url, live.key, '/v1/toolsets') : null;
  if (Array.isArray(lt?.data)) {
    toolsets = lt.data.filter((t: any) => typeof t?.name === 'string')
      .map((t: any) => ({ name: t.name, enabled: !!t.enabled, tools: Array.isArray(t.tools) ? t.tools.length : null }));
  } else {
    const names: unknown = cfg.platform_toolsets?.api_server ?? cfg.toolsets;
    if (Array.isArray(names)) toolsets = names.filter((n): n is string => typeof n === 'string').map((name) => ({ name, enabled: true, tools: null }));
  }

  const disabled = new Set<string>(Array.isArray(cfg.skills?.disabled) ? cfg.skills.disabled.filter((s: unknown) => typeof s === 'string') : []);
  let skills: HermesCapabilities['skills'];
  const ls = live ? await liveJson(live.url, live.key, '/v1/skills') : null;
  if (Array.isArray(ls?.data) && ls.data.length) {
    skills = ls.data.filter((s: any) => typeof s?.name === 'string').map((s: any) => ({ name: s.name, category: str(s.category), enabled: !disabled.has(s.name) }));
  } else {
    skills = diskSkills(home, cfg).map((s) => ({ ...s, enabled: !disabled.has(s.name) }));
  }
  skills.sort((a, b) => (a.category ?? '').localeCompare(b.category ?? '') || a.name.localeCompare(b.name));

  return { found: Object.keys(cfg).length > 0, running, source: lt || ls ? 'gateway' : 'config', mcp, toolsets, skills };
}
