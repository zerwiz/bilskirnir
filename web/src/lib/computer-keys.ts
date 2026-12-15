// What the phone's keyboard sends to a remote screen. A remote screen cannot raise a phone's keyboard, so a small text
// field the person can focus does it, and what is typed in it is turned into X key symbols for the screen (RFB).
// Pure: no DOM here, so it is tested on its own.

/** The field always holds this, so Backspace has something to delete and an Android keyboard reports it. */
export const SENTINEL = '​​';

export const KEYSYM = {
  Backspace: 0xff08, Tab: 0xff09, Enter: 0xff0d, Escape: 0xff1b, Delete: 0xffff,
  Home: 0xff50, ArrowLeft: 0xff51, ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54, PageUp: 0xff55, PageDown: 0xff56, End: 0xff57,
} as const;

/** A keyboard key that is not a letter: its key symbol, or null. */
export function specialKeysym(key: string): number | null {
  return (KEYSYM as Record<string, number>)[key] ?? null;
}

/** One typed character as an X key symbol (Latin-1 as itself, everything else as a Unicode symbol). */
export function keysymForChar(ch: string): number | null {
  const cp = ch.codePointAt(0);
  if (cp === undefined || cp === 0x200b) return null;
  if (cp === 10 || cp === 13) return KEYSYM.Enter;
  if (cp === 9) return KEYSYM.Tab;
  if (cp < 0x20 || cp === 0x7f) return null;
  return cp <= 0xff ? cp : 0x01000000 + cp;
}

export interface KeyPress { keysym: number }

/** An `input` event of the capture field → the key presses it stands for (none for a composition still being written). */
export function pressesFor(inputType: string, data: string | null): KeyPress[] {
  switch (inputType) {
    case 'deleteContentBackward': case 'deleteWordBackward': case 'deleteSoftLineBackward': return [{ keysym: KEYSYM.Backspace }];
    case 'deleteContentForward': return [{ keysym: KEYSYM.Delete }];
    case 'insertLineBreak': case 'insertParagraph': return [{ keysym: KEYSYM.Enter }];
    case 'insertText': case 'insertReplacementText': case 'insertFromPaste': case 'insertFromComposition': case 'insertCompositionText':
      return [...(data ?? '')].map(keysymForChar).filter((k): k is number => k !== null).map((keysym) => ({ keysym }));
    default: return [];
  }
}

/** A tap that the screen answers with a text field in focus: the delay before asking, so the page has moved its focus. */
export const FOCUS_ASK_DELAY_MS = 260;

/** Where a touch lands on the picture, as a point of the remote screen — for the "tap" marker only. */
export function tapPoint(box: { left: number; top: number; width: number; height: number }, x: number, y: number, screen: { width: number; height: number }) {
  const fx = Math.min(1, Math.max(0, (x - box.left) / box.width)), fy = Math.min(1, Math.max(0, (y - box.top) / box.height));
  return { x: Math.round(fx * (screen.width - 1)), y: Math.round(fy * (screen.height - 1)) };
}
