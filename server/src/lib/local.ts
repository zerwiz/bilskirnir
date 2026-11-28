/**
 * Is this request from the machine itself? (plan 396 rank 9)
 *
 * The hall listens on loopback, and a private-network or tunnel proxy reaches it over that same loopback. So a
 * loopback socket proves nothing: only a request that carries no forwarding header and names a loopback host is the
 * operator at their own machine. Every other caller signs in.
 */
import { isLoopbackHost } from './walls.js';

const FORWARDED = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'via', 'cf-connecting-ip', 'tailscale-user-login'];

export function isDirectLocal(header: (name: string) => string | undefined): boolean {
  if (FORWARDED.some((h) => header(h) !== undefined)) return false;
  const host = (header('host') ?? '').trim();
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.replace(/:\d+$/, '');
  return isLoopbackHost(name);
}
