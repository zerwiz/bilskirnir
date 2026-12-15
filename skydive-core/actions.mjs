// actions.mjs — what she may be asked to do to a screen, and which of it needs the person's own yes first.
// Pure; a desk and a phone judge an act the same way.
import { GRID } from './protocol.mjs';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(GRID, Math.max(0, v))) : null);
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, '').slice(0, max);
export const KEY_RE = /^((ctrl|shift|alt)\+){0,3}([a-z0-9]|Return|Tab|Escape|BackSpace|Delete|space|Up|Down|Left|Right|Home|End|Page_Up|Page_Down|F[0-9]{1,2})$/;
export const RISKS = ['send', 'delete', 'pay', 'signin', 'outside', 'shell'];

/** One action from untrusted model output → a clean one, or null. */
export function cleanAction(a) {
  if (!a || typeof a !== 'object') return null;
  const base = { label: clean(a.label, 80), risk: RISKS.includes(a.risk) ? a.risk : '' };
  if (a.do === 'click') {
    const x = num(a.x), y = num(a.y);
    return x === null || y === null ? null : { do: 'click', x, y, button: a.button === 'right' ? 'right' : 'left', double: a.double === true, ...base };
  }
  if (a.do === 'type') {
    const text = clean(a.text, 500);
    return text ? { do: 'type', text, ...base } : null;
  }
  if (a.do === 'key') return KEY_RE.test(a.keys || '') ? { do: 'key', keys: a.keys, ...base } : null;
  // the house's own computer: start an app, bring a window forward, open a page in a browser tab, open a file
  if (a.do === 'launch') {
    const app = clean(a.app, 40).trim();
    return /^[\w][\w .+-]*$/.test(app) ? { do: 'launch', app, ...base } : null;
  }
  if (a.do === 'focus') {
    const title = clean(a.title, 80).trim();
    return title ? { do: 'focus', title, ...base } : null;
  }
  if (a.do === 'url') {
    const url = clean(a.url, 500).trim();
    return /^https?:\/\/[^\s]+$/i.test(url) ? { do: 'url', url, newTab: a.newTab !== false, ...base } : null;
  }
  if (a.do === 'open') {
    const file = clean(a.path, 300).trim();
    return /^(\/|~\/)/.test(file) && !/(^|\/)\.\.(\/|$)/.test(file) ? { do: 'open', path: file, ...base } : null;
  }
  if (a.do === 'scroll') {
    const x = num(a.x), y = num(a.y), dy = Math.round(Math.max(-10, Math.min(10, Number(a.dy) || 0)));
    return dy ? { do: 'scroll', x: x ?? GRID / 2, y: y ?? GRID / 2, dy, ...base } : null;
  }
  return null;
}

const WORDS = [
  ['pay', /\b(pay|buy|purchase|order now|checkout|donate|betala|köp|beställ)\b/i],
  ['delete', /\b(delete|remove|erase|discard|format|wipe|uninstall|empty (the )?(trash|bin)|radera|ta bort|töm)\b/i],
  ['send', /\b(send|post|publish|reply|submit|share|tweet|skicka|publicera|svara|dela)\b/i],
  ['signin', /\b(sign[ -]?in|log[ -]?in|logga in|password|lösenord|authorize|grant access)\b/i],
  ['outside', /\b(merge|push|deploy|release|accept|agree|subscribe|install|invite|book)\b/i],
];
const TERMINALS = /foot|kitty|alacritty|ghostty|wezterm|waveterm|konsole|terminal|xterm/i;
const MESSAGING = /telegram|slack|discord|signal|whatsapp|messenger|teams|thunderbird|gmail|\bmail\b|outlook|messages|\bchat\b/i;

/** The risk of one action: the model's own word, the words around it, and where it lands. '' is safe. */
export function riskOf(action, { goal = '', active } = {}) {
  const where = `${active?.app || ''} ${active?.title || ''}`;
  if (action.do === 'scroll') return '';
  const said = `${action.label} ${action.do === 'key' ? action.keys : ''} ${action.do === 'launch' ? action.app : ''} ${action.do === 'url' ? action.url : ''}`;
  if (action.do === 'launch' && TERMINALS.test(action.app)) return 'shell';
  for (const [risk, re] of WORDS) if (re.test(said) || (action.do !== 'type' && action.risk === '' && re.test(goal) && /Return|click/.test(action.do === 'key' ? action.keys : action.do))) return risk;
  if (action.risk) return action.risk;
  if ((action.do === 'type' || action.do === 'key') && TERMINALS.test(active?.app || '')) return 'shell';
  if (action.do === 'key' && /(^|\+)Return$/.test(action.keys) && MESSAGING.test(where)) return 'send';
  if (action.do === 'type' && /\n/.test(action.text) && (MESSAGING.test(where) || TERMINALS.test(where))) return 'send';
  if (action.do === 'key' && /shift\+Delete/.test(action.keys)) return 'delete';
  return '';
}

// What the person says, matched on their own transcript — never on the model's words.
export const STOP_RE = /(^|\s)(stop|stopp|sluta|cancel|avbryt|abort)(\s|[.!,]|$)/i;
// A whole short answer only: her own question, caught by the microphone, must never read as a yes.
export const YES_RE = /^\W*((yes|yeah|yep|ja|japp)([ ,]+(please|do it|do that|go ahead|gör det|tack))?|do it|go ahead|confirmed|kör|gör det)\W*$/i;
export const NO_RE = /^\W*(no|nope|don'?t|nej|inte)\b/i;
export const SCROLL_RE = /\b(scroll|scrolla|skrolla)\s+(down|up|ner|ned|upp)\b/i;
