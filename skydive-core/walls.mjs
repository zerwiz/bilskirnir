// walls.mjs — when a frame must NOT be taken or sent. Pure rules over what the platform reports; every platform
// uses these, so a wall built once holds on the desk and on the phone.
//
// context = {
//   windows: [{ app, title }],   every window the frame would show
//   active:  { app, title },
//   passwordFocused: true | false | null (null: this platform cannot tell),
//   deskBusy: string             the call holder's name, or '' (a real desk call)
//   sealed:   string             why this machine is sealed (a confidential session), or ''
// }
// A context that could not be read refuses: unknown is never "safe".

export const NDA_PATTERNS = [/\bnda\b/i, /confidential/i, /\bvault\b/i, /hnitbj(o|ö)rg/i, /\bsecrets?\//i, /\.env\b/i];
export const SECRET_APPS = [/keepass/i, /bitwarden/i, /1password/i, /proton[ -]?pass/i, /seahorse/i, /kwallet/i, /authenticator/i, /pinentry/i, /polkit/i, /hyprlock/i, /swaylock/i, /bankid/i];
export const SIGNIN_PATTERNS = [/sign[ -]?in\b/i, /sign[ -]?up\b/i, /log[ -]?in\b/i, /\blogga in\b/i, /\bpassword\b/i, /lösenord/i, /two[- ]factor/i, /\b2fa\b/i, /verification code/i, /authenticat(e|ion)/i];

const refuse = (kind, reason) => ({ ok: false, kind, reason });

/** → { ok: true } or { ok: false, kind, reason }. `extra` is the operator's own deny list (strings or RegExps). */
export function checkWalls(context, extra = []) {
  if (!context || !Array.isArray(context.windows)) return refuse('unknown', 'I cannot read what is on the screen, so I will not look');
  if (context.deskBusy) return refuse('desk', 'a call holds the desk, so no picture of the screen is taken');
  if (context.sealed) return refuse('sealed', `this machine is sealed: ${context.sealed}`);
  if (context.passwordFocused === true) return refuse('password', 'a password field has the focus, so I am paused');
  const own = extra.map((p) => (p instanceof RegExp ? p : new RegExp(String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')));
  const windows = context.active ? [context.active, ...context.windows] : context.windows;
  for (const w of windows) {
    const hay = `${w.app || ''} ${w.title || ''}`;
    if (SECRET_APPS.some((r) => r.test(hay))) return refuse('secret-app', 'a password, lock or bank window is on the screen');
    if (NDA_PATTERNS.some((r) => r.test(hay)) || own.some((r) => r.test(hay))) return refuse('nda', 'a private or confidential window is on the screen');
    if (SIGNIN_PATTERNS.some((r) => r.test(hay))) return refuse('signin', 'a sign-in page is on the screen; that one is yours');
  }
  return { ok: true };
}

// Shapes of secrets that must not leave the machine, matched on OCR words (a token is one word).
export const TOKEN_PATTERNS = [/^sk-[A-Za-z0-9_-]{16,}/, /^gh[pousr]_[A-Za-z0-9]{20,}/, /^github_pat_[A-Za-z0-9_]{20,}/, /^AKIA[0-9A-Z]{12,}/, /^AIza[0-9A-Za-z_-]{30,}/, /^xox[baprs]-[A-Za-z0-9-]{10,}/, /^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, /^-----BEGIN/, /^\d{8,}:[A-Za-z0-9_-]{30,}/];

/**
 * Judge the text a local OCR read from a frame. words = [{ text, x, y, w, h }] in frame pixels.
 * → { verdict: 'refuse', reason } for a sign-in screen, else { verdict: 'ok', blank: [boxes to black out] }.
 */
export function judgeText(words) {
  const all = words.map((w) => w.text).join(' ');
  if (/(password|lösenord)/i.test(all) && /(sign[ -]?in|log[ -]?in|logga in|forgot|glömt)/i.test(all)) {
    return { verdict: 'refuse', reason: 'the screen shows a sign-in form' };
  }
  return { verdict: 'ok', blank: words.filter((w) => TOKEN_PATTERNS.some((r) => r.test(w.text))) };
}
