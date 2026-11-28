/**
 * The bell (plan 396 rank 4): when an approval card waits, the house's one notify door is called once, naming the
 * agent and the question. That door owns the desktop notice, Telegram, quiet hours and the record; the hall decides
 * nothing about them. BILSKIRNIR_BELL=0 keeps it silent.
 */
import { door, lastLine, run } from './ymir.js';

/** The line that leaves the machine. A command the engine wants to run may hold a secret, so it is not quoted. */
export function bellLine(agent: string, key: string, title: string): string {
  const what = key.startsWith('hermes:') ? 'run a command' : (title.split(': ')[1] ?? title);
  const line = `${agent} waits for your approval in Bilskirnir: may it ${what.replace(/\s+/g, ' ').slice(0, 120)}?`;
  return line;
}

export async function ringBell(approvalId: string, line: string): Promise<void> {
  if (process.env.BILSKIRNIR_BELL === '0') return;
  const script = door('bin', 'notify', 'send.sh');
  if (!script) { console.warn('[bell] no notify door on this machine; the card waits in the window only'); return; }
  const r = await run('bash', [script, '--source', 'engine', '--severity', 'HIGH', '--key', `bilskirnir:approval:${approvalId}`, '--message', line], 60_000);
  if (r.code !== 0) console.warn(`[bell] the notify door refused: ${lastLine(r.err) || lastLine(r.out) || r.code}`);
}
