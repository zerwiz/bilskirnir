/**
 * The hall's walls (plan 396 rank 1).
 *  - Who may be seated without signing in only exists behind a loopback door.
 *  - Which Hermes toolsets an agent holds is its own setting.
 */

export const isLoopbackHost = (host: string): boolean => {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(h);
};

/** Why the server must not start, or null when it may. */
export function bootRefusal(host: string, localOperator: string): string | null {
  if (!localOperator || isLoopbackHost(host)) return null;
  return `Refusing to start: LOCAL_OPERATOR is set and HOST is "${host}", which is not loopback. `
    + 'Anyone who reached the port would be seated as the operator. Set HOST=127.0.0.1, or unset LOCAL_OPERATOR and require sign-in.';
}

/** Every Hermes toolset the house hands out; the browser and computer tools follow the agent's screen, not this list. */
export const AGENT_TOOLSETS = ['web', 'terminal', 'file', 'skills', 'todo', 'cronjob', 'vision'] as const;
/** What a new plain agent starts with: no shell and no files. */
export const PLAIN_TOOLSETS: string[] = AGENT_TOOLSETS.filter((t) => t !== 'terminal' && t !== 'file');

/** A stored list, or null for "the whole house list" (every agent made before this setting). */
export function storedTools(value: unknown): string[] | null {
  if (typeof value !== 'string' || !value) return null;
  try {
    const v = JSON.parse(value);
    return Array.isArray(v) ? AGENT_TOOLSETS.filter((t) => v.includes(t)) : PLAIN_TOOLSETS;
  } catch { return PLAIN_TOOLSETS; } // an unreadable setting never widens what an agent holds
}

/** A list asked for by the user: every name known, at least one. */
export function askedTools(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.length) return null;
  if (v.some((t) => !(AGENT_TOOLSETS as readonly string[]).includes(t as string))) return null;
  return AGENT_TOOLSETS.filter((t) => v.includes(t));
}
