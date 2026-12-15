/**
 * Words that work the Docs panel while he talks (plan 452 step 6): "undo that", "save", "stop", "show me".
 * Only a whole short utterance counts, so "I would not save it" or a long sentence that happens to contain "stop"
 * is left to the agent. Anything this does not match goes to the agent as speech, as it always did.
 */
export type DocCommand = 'undo' | 'save' | 'stop' | 'show';

const clean = (t: string) => t.toLowerCase().replace(/[.,!?;:"“”']/g, ' ').replace(/\s+/g, ' ').trim();
const LEAD = /^(?:ok(?:ay)?|hey|please|and|now|just|so|um|uh)\s+/;

const UNDO = /^(?:undo|revert|take back)(?: (?:that|it|this|the last (?:change|edit|one)|your last (?:change|edit)|the change|the edit))?(?: please)?$/;
const SAVE = /^save(?: (?:it|that|this|the (?:doc|document|file|page)|the changes|my changes))?(?: please)?$/;
const STOP = /^(?:stop|wait|hold on|hold up|pause|stop (?:editing|writing|typing)|stop it)(?: please)?$/;
const SHOW = /^(?:show me|open|bring up|let me see)(?: (?:it|that|this|the (?:doc|document|panel|docs panel|page|editor)))?(?: please)?$/;

export function matchDocCommand(said: string): DocCommand | null {
  let t = clean(said);
  if (!t || t.length > 60) return null;
  for (let i = 0; i < 3 && LEAD.test(t); i++) t = t.replace(LEAD, '');
  t = t.replace(/ please$/, '');
  if (UNDO.test(t)) return 'undo';
  if (SAVE.test(t)) return 'save';
  if (STOP.test(t)) return 'stop';
  if (SHOW.test(t) && t !== 'open') return 'show';
  return null;
}

/** Set by the Docs store; the voice call tells it each settled line he spoke. */
let hear: ((said: string) => void) | null = null;
export const onHeard = (fn: ((said: string) => void) | null) => { hear = fn; };
export const heard = (said: string) => { try { hear?.(said); } catch { /* never breaks the call */ } };
