/**
 * The hall's height follows the screen that is really there, above a phone's keyboard (brief item 1, 2026-12-13).
 *
 * A phone's keyboard either shrinks the layout viewport (Chrome with `interactive-widget=resizes-content`, older
 * Firefox) or only the visual viewport (Firefox for Android since 132, Safari). In the second case `100dvh` stays the
 * full screen, the composer sits under the keyboard, and the browser pans the page to keep the caret in view: the
 * composer is clipped and its buttons are gone. So the shell's height is `--app-h`, the smaller of the layout height
 * and the visual height, kept current on every resize and scroll of either, and a pan the browser made is undone.
 * Firefox may not tell the visual viewport's new size until something scrolls (bugzilla 1886881), so after a field
 * takes focus the height is read again on each frame for a moment. The same remedy Discourse took for its composer.
 */
const FOLLOW_MS = 900;

export function measure(win: { innerHeight: number; visualViewport?: { height: number } | null }): number {
  const vv = win.visualViewport?.height;
  return Math.round(vv && vv > 0 ? Math.min(win.innerHeight, vv) : win.innerHeight);
}

const typing = (el: Element | null) => !!el && (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit'].includes(el.type)) || (el as HTMLElement).isContentEditable);

export function followViewport(win: Window = window): () => void {
  const root = win.document.documentElement;
  let last = -1;
  const apply = () => {
    const h = measure(win);
    if (h !== last) { last = h; root.style.setProperty('--app-h', `${h}px`); }
    // the shell is never taller than the screen, so a pan the browser made to reach the caret is only harm: undo it
    if (win.scrollY !== 0 && typing(win.document.activeElement)) win.scrollTo(0, 0);
  };
  let until = 0;
  let frame = 0;
  const follow = () => {
    apply();
    if (performance.now() < until) frame = win.requestAnimationFrame(follow);
  };
  const onFocus = (e: FocusEvent) => {
    if (!typing(e.target as Element)) return;
    until = performance.now() + FOLLOW_MS;
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(follow);
  };
  const onBlur = () => { until = performance.now() + FOLLOW_MS; win.cancelAnimationFrame(frame); frame = win.requestAnimationFrame(follow); };
  apply();
  win.addEventListener('resize', apply);
  win.visualViewport?.addEventListener('resize', apply);
  win.visualViewport?.addEventListener('scroll', apply);
  win.addEventListener('focusin', onFocus);
  win.addEventListener('focusout', onBlur);
  return () => {
    win.cancelAnimationFrame(frame);
    win.removeEventListener('resize', apply);
    win.visualViewport?.removeEventListener('resize', apply);
    win.visualViewport?.removeEventListener('scroll', apply);
    win.removeEventListener('focusin', onFocus);
    win.removeEventListener('focusout', onBlur);
  };
}
