import { describeCalls } from './calls.js';
import { db } from './db.js';
import { viewerFor } from './library.js';

/** What an agent may say about "what is waiting on me": the operator's calls, to the operator only. */
export function myCalls(userId: string): string {
  const email = String((db.prepare('SELECT email FROM users WHERE id=?').get(userId) as any)?.email ?? '');
  if (!viewerFor(email).operator) return 'Only the operator has calls here; this user has none to read.';
  return describeCalls();
}
