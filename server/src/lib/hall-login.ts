/**
 * One login (2026-12-12): Bilskirnir behind Gimlé's hall. The hall's proxy has already proved who is asking
 * (forward_auth to the hall) and hands the identity on as `Remote-Email` / `Remote-User` / `Remote-Name`, then
 * reverse-proxies to this server on loopback. Gimlé's desk and Valaskjálf trust `Remote-User` the same way.
 *
 * The headers are believed only on that road: the socket is loopback (the proxy on this machine) AND the request
 * carries the proxy's forwarding mark. A request straight to the port, with no forwarding mark, is the machine itself
 * (lib/local.ts) and its `Remote-*` headers are ignored. `HALL_LOGIN=0` turns the road off.
 *
 * What this cannot tell apart: another program on this same machine that writes both the forwarding mark and the
 * headers itself. That is the same trust the desk and Valaskjálf give; a shared secret from the proxy would close it.
 */
import { isLoopbackHost } from './walls.js';

export interface HallIdentity { email: string; name?: string }

const MARK = ['x-forwarded-for', 'x-forwarded-host', 'forwarded'];
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** A socket address is loopback: 127.0.0.0/8, ::1, or the IPv4-mapped form of either. */
export function loopbackSocket(addr: string | undefined): boolean {
  if (!addr) return false;
  const a = addr.replace(/^::ffff:/i, '');
  return isLoopbackHost(a) || a === '::1';
}

/** Who the hall says is asking, or null when the request did not come through the hall's proxy. */
export function hallIdentity(header: (name: string) => string | undefined, remoteAddress: string | undefined): HallIdentity | null {
  if (process.env.HALL_LOGIN === '0') return null;
  if (!loopbackSocket(remoteAddress)) return null;
  if (!MARK.some((h) => header(h) !== undefined)) return null;
  const email = (header('remote-email') ?? '').trim().toLowerCase();
  const user = (header('remote-user') ?? '').trim();
  const address = EMAIL.test(email) ? email : EMAIL.test(user) ? user.toLowerCase() : '';
  if (!address) return null;
  const name = (header('remote-name') ?? '').trim().slice(0, 80) || undefined;
  return { email: address, name };
}
