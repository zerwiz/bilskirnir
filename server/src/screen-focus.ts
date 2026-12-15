// Is a text field focused on this agent's screen? The phone asks after a tap in Take control: if one is, it raises its
// own keyboard, because a remote screen cannot. The browser on the screen answers through its DevTools port; any
// other window (a terminal, a native dialog) cannot be asked, and the person opens the keyboard with its button.
import { WebSocket } from 'ws';
import { cdpPortFor } from './desk.js';

export const EDITABLE_JS = `(() => { const a = document.activeElement; if (!a || !document.hasFocus()) return false;
  if (a.isContentEditable) return true;
  if (a.tagName === 'TEXTAREA') return !a.readOnly && !a.disabled;
  if (a.tagName !== 'INPUT') return false;
  return !a.readOnly && !a.disabled && !/^(button|checkbox|radio|submit|range|color|file|image|reset|hidden)$/i.test(a.type || 'text'); })()`;

interface Target { type: string; webSocketDebuggerUrl?: string }

function evaluate(url: string, expression: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const ws = new WebSocket(url);
    const finish = (v: boolean) => { if (done) return; done = true; clearTimeout(t); try { ws.close(); } catch { /* gone */ } resolve(v); };
    const t = setTimeout(() => finish(false), timeoutMs);
    ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })));
    ws.on('message', (data) => {
      try { const m = JSON.parse(String(data)); if (m.id === 1) finish(m.result?.result?.value === true); } catch { finish(false); }
    });
    ws.on('error', () => finish(false));
  });
}

/** Whether any page of the browser on this screen has a text field focused. */
export async function editableFocused(screenId: string, opts: { base?: string; timeoutMs?: number } = {}): Promise<boolean> {
  const timeoutMs = opts.timeoutMs ?? 1500;
  try {
    const r = await fetch(`${opts.base ?? `http://127.0.0.1:${cdpPortFor(screenId)}`}/json/list`, { signal: AbortSignal.timeout(timeoutMs) });
    const pages = ((await r.json()) as Target[]).filter((p) => p.type === 'page' && p.webSocketDebuggerUrl);
    const answers = await Promise.all(pages.slice(0, 8).map((p) => evaluate(p.webSocketDebuggerUrl!, EDITABLE_JS, timeoutMs)));
    return answers.some(Boolean);
  } catch { return false; }
}
