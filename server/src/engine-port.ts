import fs from 'node:fs';
import path from 'node:path';

/**
 * Who holds a loopback port (plan 421 part 3). Before the hall adopts or talks to a gateway on a bot's port, it checks
 * that the program listening there is the bot's own gateway: the process whose HERMES_HOME is the bot's engine folder.
 *
 * Read from /proc (Linux): the listening socket's inode in /proc/net/tcp{,6}, then which process holds that socket.
 * Where /proc is missing (macOS), every answer is 'unknown' and the caller falls back to the gateway's own key check.
 */

const real = (p: string) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

/** The inodes of the sockets listening on `port` (any address), or null when this machine has no /proc/net/tcp. */
export function listeningInodes(port: number): Set<string> | null {
  const hex = port.toString(16).toUpperCase().padStart(4, '0');
  const out = new Set<string>();
  let readable = false;
  for (const f of ['/proc/net/tcp', '/proc/net/tcp6']) {
    let text = '';
    try { text = fs.readFileSync(f, 'utf8'); readable = true; } catch { continue; }
    for (const line of text.split('\n').slice(1)) {
      const c = line.trim().split(/\s+/);
      // sl local_address rem_address st tx:rx tr:when retrnsmt uid timeout inode
      if (c.length < 10 || c[3] !== '0A') continue;   // 0A = LISTEN
      if (c[1].split(':')[1] === hex) out.add(c[9]);
    }
  }
  return readable ? out : null;
}

/** Is anything listening on `port`? null when this machine cannot say. */
export function portListening(port: number): boolean | null {
  const s = listeningInodes(port);
  return s === null ? null : s.size > 0;
}

/** Does process `pid` hold one of these sockets? */
function holds(pid: number, inodes: Set<string>): boolean {
  let fds: string[] = [];
  try { fds = fs.readdirSync(`/proc/${pid}/fd`); } catch { return false; }
  for (const fd of fds) {
    let link = '';
    try { link = fs.readlinkSync(`/proc/${pid}/fd/${fd}`); } catch { continue; }
    const m = /^socket:\[(\d+)\]$/.exec(link);
    if (m && inodes.has(m[1])) return true;
  }
  return false;
}

/** The HERMES_HOME a process was started with (null when unreadable or unset). */
export function homeOfPid(pid: number): string | null {
  try {
    const e = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').find((x) => x.startsWith('HERMES_HOME='));
    return e ? e.slice('HERMES_HOME='.length) : null;
  } catch { return null; }
}

/** The process holding one of these sockets, among the processes this user may see (null when none is visible). */
function holderOf(inodes: Set<string>): number | null {
  let pids: string[] = [];
  try { pids = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)); } catch { return null; }
  for (const p of pids) if (holds(Number(p), inodes)) return Number(p);
  return null;
}

export type PortOwner =
  | { state: 'free' }
  | { state: 'mine'; pid: number }
  | { state: 'stranger'; pid: number | null; home: string | null }
  | { state: 'unknown' };

/**
 * Who listens on `port`, judged against the bot's engine folder `home`. `candidates` are the pids the bot's own files
 * name (its gateway.pid); they are checked first, so the common case reads a handful of links, not every process.
 */
export function portOwner(port: number, home: string, candidates: (number | null | undefined)[] = []): PortOwner {
  const inodes = listeningInodes(port);
  if (inodes === null) return { state: 'unknown' };
  if (inodes.size === 0) return { state: 'free' };
  const want = real(home);
  const own = (pid: number) => { const h = homeOfPid(pid); return h !== null && real(h) === want; };
  for (const c of candidates) if (c && c > 1 && holds(c, inodes) && own(c)) return { state: 'mine', pid: c };
  const pid = holderOf(inodes);
  if (pid && own(pid)) return { state: 'mine', pid };
  return { state: 'stranger', pid, home: pid ? homeOfPid(pid) : null };
}

/** Every process this user may see whose HERMES_HOME lies under `dir` (a test hall's ground). */
export function gatewaysUnder(dir: string): number[] {
  const root = real(dir);
  let pids: string[] = [];
  try { pids = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)); } catch { return []; }
  return pids.map(Number).filter((pid) => {
    if (pid === process.pid) return false;
    const h = homeOfPid(pid);
    return !!h && (real(h) === root || real(h).startsWith(root + path.sep));
  });
}

/** Stop every gateway started with a HERMES_HOME under `dir`: TERM to its group, then KILL what is left. */
export async function reapGatewaysUnder(dir: string, graceMs = 3000): Promise<number[]> {
  const pids = gatewaysUnder(dir);
  const signal = (pid: number, sig: NodeJS.Signals) => { try { process.kill(-pid, sig); } catch { try { process.kill(pid, sig); } catch { /* gone */ } } };
  for (const p of pids) signal(p, 'SIGTERM');
  const end = Date.now() + graceMs;
  const alive = (p: number) => { try { process.kill(p, 0); return true; } catch { return false; } };
  while (Date.now() < end && pids.some(alive)) await new Promise((r) => setTimeout(r, 100));
  for (const p of pids.filter(alive)) signal(p, 'SIGKILL');
  return pids;
}
